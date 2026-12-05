import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { AuthRequest, requireAuth } from './src/middleware/auth.ts';
import {
  AI_MODEL_NAME,
  analyzeEventPhoto,
  answerLeadershipChat,
  classifyCustomerFeedback,
  generateCrossEventInsights,
  generateEventIntelligenceReport,
} from './src/services/ai.ts';
import { sendLeadershipEmail } from './src/services/email.ts';
import { generateEventReportPdfBuffer } from './src/services/pdf.ts';

const PORT = 3000;
const app = express();

app.use(express.json({ limit: '12mb' }));
app.use(express.urlencoded({ extended: true }));

const uploadsDir = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.bin';
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'video/mp4',
      'video/webm',
      'video/quicktime',
    ];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported media file type: ${file.mimetype}`));
    }
  },
});

function resolveSafeMediaPath(fileUrl: string): string | null {
  if (typeof fileUrl !== 'string') return null;
  if (fileUrl.startsWith('/uploads/')) {
    const fname = fileUrl.replace('/uploads/', '');
    if (!/^[a-zA-Z0-9._-]+$/.test(fname)) return null;
    const candidate = path.resolve(uploadsDir, fname);
    if (candidate.startsWith(uploadsDir + path.sep) && fs.existsSync(candidate)) {
      return candidate;
    }
  } else if (fileUrl.startsWith('/src/assets/images/')) {
    const assetsDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
    const fname = path.basename(fileUrl);
    if (!/^[a-zA-Z0-9._-]+$/.test(fname)) return null;
    const candidate = path.resolve(assetsDir, fname);
    if (candidate.startsWith(assetsDir + path.sep) && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

// Safe static upload serving with path confinement
app.get('/uploads/:filename', (req, res) => {
  const filename = req.params.filename;
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
    return res.status(400).json({ error: 'Invalid filename' });
  }
  const resolved = path.resolve(uploadsDir, filename);
  if (!resolved.startsWith(uploadsDir + path.sep)) {
    return res.status(403).json({ error: 'Forbidden path' });
  }
  if (!fs.existsSync(resolved)) {
    return res.status(404).json({ error: 'Media file not found' });
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(resolved);
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'Sids Farm BTL Marketing Intelligence Platform' });
});

// Media upload + optional instant Gemini visual audit
app.post('/api/media/upload', requireAuth, upload.array('files', 10), async (req: AuthRequest, res) => {
  try {
    const { eventName, eventCategory, venueName, category, runAiAnalysis } = req.body;
    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) {
      return res.status(400).json({ error: 'No media files uploaded.' });
    }

    const uploadedItems = [];
    for (const f of files) {
      const isVideo = f.mimetype.startsWith('video/');
      let aiAnalysis = null;
      if (!isVideo && runAiAnalysis === 'true') {
        try {
          const buf = fs.readFileSync(f.path);
          aiAnalysis = await analyzeEventPhoto(buf.toString('base64'), f.mimetype, {
            eventName: String(eventName || 'BTL Activation'),
            category: String(eventCategory || 'Community Activation'),
            venueName: String(venueName || 'Field Venue'),
            mediaCategory: String(category || 'Event Photo'),
          });
        } catch (err) {
          console.warn('Instant photo AI analysis skipped:', err);
        }
      }

      uploadedItems.push({
        mediaType: isVideo ? 'video' : 'image',
        category: String(category || (isVideo ? 'Event Video' : 'Event Photo')),
        fileName: f.originalname,
        mimeType: f.mimetype,
        fileUrl: `/uploads/${f.filename}`,
        fileSize: f.size,
        aiAnalysis,
      });
    }

    res.status(201).json({ files: uploadedItems });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Media upload failed.' });
  }
});

// Analyze existing image via Gemini Vision
app.post('/api/media/analyze', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { fileUrl, mimeType, eventName, category, venueName, mediaCategory } = req.body;
    const filePath = resolveSafeMediaPath(String(fileUrl || ''));
    if (!filePath) {
      return res.status(404).json({ error: 'Image file not found on storage.' });
    }

    const buf = fs.readFileSync(filePath);
    const analysis = await analyzeEventPhoto(buf.toString('base64'), String(mimeType || 'image/jpeg'), {
      eventName: String(eventName || 'Sids Farm BTL Event'),
      category: String(category || 'Community Activation'),
      venueName: String(venueName || 'Field Venue'),
      mediaCategory: String(mediaCategory || 'Event Photo'),
    });

    res.json({ aiAnalysis: analysis });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Image AI analysis failed.' });
  }
});

// Classify customer feedback with Gemini
app.post('/api/ai/classify-feedback', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { feedbackText, product } = req.body;
    if (!feedbackText) return res.status(400).json({ error: 'feedbackText is required' });
    const result = await classifyCustomerFeedback(String(feedbackText), String(product || 'Sids Farm Product'));
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'AI classification failed.' });
  }
});

// Generate single-event AI report + formatted email + optional auto-email dispatch
app.post('/api/ai/event-report', requireAuth, async (req: AuthRequest, res) => {
  try {
    const {
      event,
      teamMembers = [],
      attendance = [],
      products = [],
      feedback = [],
      sales = [],
      trials = [],
      leads = [],
      competitors = [],
      media = [],
      nextVersion = 1,
      emailSettings,
      autoEmail = false,
    } = req.body;

    if (!event || !event.id) {
      return res.status(400).json({ error: 'Valid event bundle is required.' });
    }

    // Step 5: Analyze up to 3 unanalyzed local images in parallel so report generation stays fast
    const mediaUpdates: { id: string; aiAnalysis: Record<string, any> }[] = [];
    const pendingImages = media
      .filter((m: any) => m.mediaType === 'image' && !m.aiAnalysis && m.fileUrl)
      .slice(0, 3);

    const analyzedById = new Map<string, Record<string, any>>();
    await Promise.all(
      pendingImages.map(async (m: any) => {
        const localFilePath = resolveSafeMediaPath(String(m.fileUrl));
        if (!localFilePath) return;
        try {
          const buf = fs.readFileSync(localFilePath);
          const analysis = await analyzeEventPhoto(buf.toString('base64'), String(m.mimeType || 'image/jpeg'), {
            eventName: String(event.name || ''),
            category: String(event.category || ''),
            venueName: String(event.venueName || ''),
            mediaCategory: String(m.category || 'Event Photo'),
          });
          if (m.id) {
            analyzedById.set(String(m.id), analysis);
            mediaUpdates.push({ id: m.id, aiAnalysis: analysis });
          }
        } catch (imgErr) {
          console.warn('Photo analysis skipped:', imgErr);
        }
      })
    );

    const enrichedMedia = media.map((m: any) => ({
      ...m,
      aiAnalysis: m.aiAnalysis || (m.id ? analyzedById.get(String(m.id)) || null : null),
    }));

    // Step 6: Structured Gemini Intelligence Report
    const aiResult = await generateEventIntelligenceReport({
      event,
      teamMembers,
      attendance,
      products,
      feedback,
      sales,
      trials,
      leads,
      competitors,
      media: enrichedMedia,
    });

    const missingFlags: string[] = Array.isArray(aiResult.missingDataFlags)
      ? aiResult.missingDataFlags.map((f: unknown) => String(f ?? '').trim()).filter(Boolean)
      : [];
    if (feedback.length === 0 && !missingFlags.some((f) => f.toLowerCase().includes('feedback'))) {
      missingFlags.push('No customer feedback entries recorded for this event.');
    }
    if (sales.length === 0 && !missingFlags.some((f) => f.toLowerCase().includes('sales'))) {
      missingFlags.push('No sales records entered for this event.');
    }
    if (enrichedMedia.length === 0 && !missingFlags.some((f) => f.toLowerCase().includes('photo') || f.toLowerCase().includes('media'))) {
      missingFlags.push('No event photographs uploaded.');
    }
    aiResult.missingDataFlags = missingFlags;

    const emailCfg = emailSettings || {
      recipients: ['harshavardanreddy7730@gmail.com'],
      ccRecipients: [],
      autoSendOnComplete: true,
      senderDisplayName: 'Sids Farm BTL Marketing Team',
      subjectTemplate: 'Sids Farm BTL Intelligence Report – [Event Name] – [Event Date]',
      includePdfAttachment: true,
      customGreeting: 'Dear Leadership Team,',
      customClosing: 'Regards,\nSids Farm BTL Marketing Team.',
    };

    const rawSubject = String(emailCfg.subjectTemplate || 'Sids Farm BTL Intelligence Report – [Event Name] – [Event Date]')
      .replace('[Event Name]', String(event.name || 'BTL Event'))
      .replace('[Event Date]', String(event.eventDate || ''))
      .trim();
    const emailSubject = rawSubject || `Sids Farm BTL Intelligence Report – ${String(event.name || event.eventCode || 'Event')}`;

    const totalRevenue = sales.reduce((s: number, r: any) => s + Number(r.totalRevenue || 0), 0);
    const totalUnits = sales.reduce((s: number, r: any) => s + Number(r.unitsSold || 0), 0);
    const posCount = feedback.filter((f: any) => f.sentiment === 'Positive').length;
    const negCount = feedback.filter((f: any) => f.sentiment === 'Negative').length;
    const neuCount = feedback.filter((f: any) => f.sentiment === 'Neutral').length;

    const emailBody = `${emailCfg.customGreeting || 'Dear Leadership Team,'}

Please find below the BTL event performance and consumer intelligence report.

1. Event Overview
- Event: ${event.name} (${event.eventCode})
- Category: ${event.category}
- Date & Venue: ${event.eventDate} | ${event.venueName}, ${event.location}
- Team Leader: ${event.teamLeaderName}

2. Consumer Engagement
- Actual Footfall: ${event.actualFootfall}
- Samples Distributed: ${event.samplesDistributed}
- Leads Generated: ${leads.length}

3. Product Sales Performance
- Total Revenue Recorded: INR ${totalRevenue.toLocaleString('en-IN')}
- Total Units Sold: ${totalUnits}
- ${aiResult.productIntelligence?.salesComparisonNote || 'See attached PDF for SKU-level breakdown.'}

4. Customer Feedback
- Total Responses: ${feedback.length} (${posCount} Positive, ${negCount} Negative, ${neuCount} Neutral)
- Positive Highlights: ${(aiResult.customerIntelligence?.positiveThemes || []).join(' | ') || 'None recorded'}

5. Major Consumer Issues
- ${(aiResult.customerIntelligence?.recurringComplaints || []).join('\n- ') || 'No recurring issues flagged.'}

6. Competitor Intelligence
- Mentioned Brands: ${(aiResult.competitorIntelligence?.mentionedBrands || []).join(', ') || 'None recorded'}
- Summary: ${aiResult.competitorIntelligence?.pricingAndPromoSummary || 'No competitor pricing data recorded.'}

7. Key Observations
- ${aiResult.summary}
${missingFlags.length > 0 ? `- Data Completeness Flags: ${missingFlags.join('; ')}` : ''}

8. Recommended Business Actions
- ${(aiResult.marketingIntelligence?.recommendedActions || []).join('\n- ') || 'Continue monitoring follow-ups.'}

Please find the detailed event report attached.

${emailCfg.customClosing || 'Regards,\nSids Farm BTL Marketing Team.'}`;

    let sendResult = null;
    if (autoEmail) {
      const pdfBuffer = generateEventReportPdfBuffer({
        event,
        sales,
        feedback,
        competitors,
        trials,
        leadsCount: leads.length,
        reportData: aiResult,
        reportVersion: Number(nextVersion || 1),
      });

      sendResult = await sendLeadershipEmail({
        to: emailCfg.recipients || [],
        cc: emailCfg.ccRecipients || [],
        subject: emailSubject,
        bodyText: emailBody,
        pdfBuffer: emailCfg.includePdfAttachment !== false ? pdfBuffer : undefined,
        pdfFilename: `${event.eventCode}_Intelligence_Report_v${nextVersion}.pdf`,
        gmailAccessToken: req.gmailAccessToken,
        senderName: emailCfg.senderDisplayName,
      });
    }

    res.json({
      modelVersion: AI_MODEL_NAME,
      aiResult,
      mediaUpdates,
      missingFlags,
      emailSubject,
      emailBody,
      sendResult,
    });
  } catch (err: any) {
    console.error('Event AI report error:', err);
    res.status(500).json({ error: err.message || 'Failed to generate AI event report.' });
  }
});

// Cross-event AI intelligence synthesis
app.post('/api/ai/insights', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { events = [], feedback = [], sales = [], competitors = [] } = req.body;
    const insights = await generateCrossEventInsights({ events, feedback, sales, competitors });
    res.json({
      modelVersion: AI_MODEL_NAME,
      insights,
    });
  } catch (err: any) {
    console.error('Cross-event AI error:', err);
    res.status(500).json({ error: err.message || 'Failed to synthesize cross-event AI insights.' });
  }
});

// Grounded AI Leadership Chat
app.post('/api/ai/chat', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { question, history = [], dbContext } = req.body;
    if (!question) return res.status(400).json({ error: 'Question is required' });
    const result = await answerLeadershipChat(String(question), Array.isArray(history) ? history : [], {
      events: dbContext?.events || [],
      feedback: dbContext?.feedback || [],
      sales: dbContext?.sales || [],
      competitors: dbContext?.competitors || [],
      trials: dbContext?.trials || [],
      leadsCount: Number(dbContext?.leadsCount || 0),
    });
    res.json(result);
  } catch (err: any) {
    console.error('AI chat error:', err);
    res.status(500).json({ error: err.message || 'AI assistant failed to answer.' });
  }
});

// Stream PDF buffer for any report payload
app.post('/api/reports/pdf', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { event, sales = [], feedback = [], competitors = [], trials = [], leadsCount = 0, reportData = {}, reportVersion = 1 } =
      req.body;
    if (!event) return res.status(400).json({ error: 'Event payload is required for PDF generation.' });

    const pdfBuffer = generateEventReportPdfBuffer({
      event,
      sales,
      feedback,
      competitors,
      trials,
      leadsCount: Number(leadsCount),
      reportData,
      reportVersion: Number(reportVersion),
    });

    const filename = `${event.eventCode || 'BTL'}_Intelligence_Report_v${reportVersion}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(pdfBuffer);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to generate PDF report.' });
  }
});

// Send Leadership Email via Gmail API / SMTP with generated PDF attachment
app.post('/api/reports/send-email', requireAuth, async (req: AuthRequest, res) => {
  try {
    const {
      to = [],
      cc = [],
      subject,
      bodyText,
      senderName,
      includePdfAttachment = true,
      event,
      sales = [],
      feedback = [],
      competitors = [],
      trials = [],
      leadsCount = 0,
      reportData = {},
      reportVersion = 1,
    } = req.body;

    if (!subject || !bodyText) {
      return res.status(400).json({ error: 'Email subject and body are required.' });
    }

    let pdfBuffer: Buffer | undefined;
    if (includePdfAttachment && event) {
      pdfBuffer = generateEventReportPdfBuffer({
        event,
        sales,
        feedback,
        competitors,
        trials,
        leadsCount: Number(leadsCount),
        reportData,
        reportVersion: Number(reportVersion),
      });
    }

    const sendResult = await sendLeadershipEmail({
      to,
      cc,
      subject,
      bodyText,
      pdfBuffer,
      pdfFilename: `${event?.eventCode || 'BTL'}_Intelligence_Report_v${reportVersion}.pdf`,
      gmailAccessToken: req.gmailAccessToken,
      senderName,
    });

    res.json({ sendResult });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to dispatch email.' });
  }
});

// Vite / Static Serving
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sids Farm BTL Intelligence Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
