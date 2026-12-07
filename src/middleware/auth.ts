import { NextFunction, Request, Response } from 'express';
import { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  gmailAccessToken?: string;
  googleAccessToken?: string;
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
  }

  const token = authHeader.split('Bearer ')[1]?.trim();
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Empty authentication token' });
  }

  let decodedToken: DecodedIdToken;
  try {
    decodedToken = await adminAuth.verifyIdToken(token);
  } catch (error) {
    console.error('Token verification failed:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired session token' });
  }

  req.user = decodedToken;

  const googleTokenHeader = req.headers['x-google-access-token'] || req.headers['x-gmail-access-token'];
  if (typeof googleTokenHeader === 'string' && googleTokenHeader.trim().length > 0) {
    const cleanToken = googleTokenHeader.trim();
    req.googleAccessToken = cleanToken;
    req.gmailAccessToken = cleanToken;
  }

  next();
};
