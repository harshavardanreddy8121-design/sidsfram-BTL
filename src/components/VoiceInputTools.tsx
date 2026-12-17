import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';

export type VoiceInputMode = 'text' | 'search' | 'tel' | 'number' | 'email';

const SPOKEN_DIGIT_WORDS: Record<string, string> = {
  zero: '0',
  oh: '0',
  o: '0',
  one: '1',
  two: '2',
  to: '2',
  too: '2',
  three: '3',
  four: '4',
  for: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  ate: '8',
  nine: '9',
};

export function formatSpokenTranscript(raw: string, mode: VoiceInputMode = 'text'): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  if (mode === 'tel' || mode === 'number') {
    const tokens = clean.toLowerCase().split(/\s+/);
    let out = '';
    for (const tok of tokens) {
      if (tok === 'plus' && mode === 'tel' && out.length === 0) {
        out += '+';
      } else if (tok === 'point' || tok === 'dot') {
        if (mode === 'number' && !out.includes('.')) out += '.';
      } else if (SPOKEN_DIGIT_WORDS[tok] !== undefined) {
        out += SPOKEN_DIGIT_WORDS[tok];
      } else {
        const stripped = mode === 'tel' ? tok.replace(/[^\d+]/g, '') : tok.replace(/[^\d.]/g, '');
        out += stripped;
      }
    }
    return out;
  }

  if (mode === 'email') {
    return clean
      .toLowerCase()
      .replace(/\s+at\s+the\s+rate\s+/g, '@')
      .replace(/\s+at\s+/g, '@')
      .replace(/\s+dot\s+/g, '.')
      .replace(/\s+underscore\s+/g, '_')
      .replace(/\s+dash\s+/g, '-')
      .replace(/\s+hyphen\s+/g, '-')
      .replace(/\s+/g, '');
  }

  return clean;
}

function combineValue(baseValue: string, spokenRaw: string, mode: VoiceInputMode, replace: boolean): string {
  const formatted = formatSpokenTranscript(spokenRaw, mode);
  if (!formatted) return baseValue;
  if (replace || mode === 'search' || mode === 'tel' || mode === 'number' || mode === 'email') {
    return formatted;
  }
  const trimmedBase = baseValue.trimEnd();
  if (!trimmedBase) return formatted;
  return `${trimmedBase} ${formatted}`;
}

function getSpeechRecognitionCtor(): any {
  if (typeof window === 'undefined') return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

// Track active global recognition instance so only one mic listens at a time
let activeStopHandler: (() => void) | null = null;

interface VoiceMicButtonProps {
  value: string | number | null | undefined;
  onValueChange: (nextValue: string) => void;
  mode?: VoiceInputMode;
  replace?: boolean;
  label?: string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  title?: string;
  ariaLabel?: string;
  onUnsupported?: (msg: string) => void;
}

export const VoiceMicButton: React.FC<VoiceMicButtonProps> = ({
  value,
  onValueChange,
  mode = 'text',
  replace,
  label,
  size = 'sm',
  className = '',
  title,
  ariaLabel,
  onUnsupported,
}) => {
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const baseValueRef = useRef<string>('');
  const latestValueRef = useRef<string>(String(value ?? ''));
  const onChangeRef = useRef(onValueChange);

  latestValueRef.current = String(value ?? '');
  onChangeRef.current = onValueChange;

  const stopListening = () => {
    try {
      recognitionRef.current?.stop?.();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setListening(false);
  };

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
      if (activeStopHandler === stopListening) {
        activeStopHandler = null;
      }
    };
  }, []);

  const showTempNotice = (msg: string) => {
    setNotice(msg);
    onUnsupported?.(msg);
    window.setTimeout(() => setNotice(null), 3000);
  };

  const handleToggle = () => {
    if (listening) {
      stopListening();
      if (activeStopHandler === stopListening) activeStopHandler = null;
      return;
    }

    const SpeechRecognition = getSpeechRecognitionCtor();
    if (!SpeechRecognition) {
      showTempNotice('Voice typing works in Chrome, Edge, or Safari.');
      return;
    }

    if (activeStopHandler && activeStopHandler !== stopListening) {
      activeStopHandler();
    }

    const shouldReplace =
      replace !== undefined
        ? replace
        : mode === 'search' || mode === 'tel' || mode === 'number' || mode === 'email';

    baseValueRef.current = latestValueRef.current;

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.continuous = mode === 'text';
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event: any) => {
      let combinedTranscript = '';
      for (let i = 0; i < event.results.length; i++) {
        combinedTranscript += event.results[i][0].transcript + ' ';
      }
      const nextVal = combineValue(baseValueRef.current, combinedTranscript, mode, shouldReplace);
      onChangeRef.current(nextVal);
    };

    recognition.onerror = (ev: any) => {
      if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
        showTempNotice('Microphone access blocked. Allow mic permission in browser.');
      }
      setListening(false);
      if (activeStopHandler === stopListening) activeStopHandler = null;
    };

    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
      if (activeStopHandler === stopListening) activeStopHandler = null;
    };

    try {
      recognitionRef.current = recognition;
      activeStopHandler = stopListening;
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
      recognitionRef.current = null;
      showTempNotice('Could not start microphone. Please try again.');
    }
  };

  const sizeCls =
    size === 'xs'
      ? 'min-h-[34px] min-w-[34px] px-2 py-1 text-[11px]'
      : size === 'md'
        ? 'min-h-[42px] min-w-[42px] px-3 py-2 text-xs'
        : 'min-h-[38px] min-w-[38px] px-2.5 py-1.5 text-[11px]';

  return (
    <span className="relative inline-flex items-center shrink-0">
      <button
        type="button"
        onClick={handleToggle}
        title={title || (listening ? 'Stop voice input' : 'Speak instead of typing')}
        aria-label={ariaLabel || (listening ? 'Stop voice typing' : 'Start voice typing')}
        aria-pressed={listening}
        className={`inline-flex items-center justify-center gap-1 rounded-xl border font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${sizeCls} ${
          listening
            ? 'border-[#DC2626] bg-[#FEF2F2] text-[#B91C1C] dark:bg-[#2A1215] dark:border-[#7F1D1D] dark:text-[#FCA5A5]'
            : 'border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] hover:border-[#0D6E47] hover:text-[#0D6E47] dark:hover:border-[#34D399] dark:hover:text-[#34D399]'
        } ${className}`}
      >
        {listening ? <MicOff className="w-3.5 h-3.5 shrink-0" /> : <Mic className="w-3.5 h-3.5 shrink-0" />}
        {label ? <span>{listening ? 'Stop' : label}</span> : listening ? <span>Stop</span> : null}
      </button>
      {notice && (
        <span
          role="status"
          className="absolute bottom-full right-0 mb-1.5 z-50 px-2.5 py-1.5 rounded-lg bg-[#0C1C12] text-white text-[10px] font-medium whitespace-nowrap shadow-md pointer-events-none"
        >
          {notice}
        </span>
      )}
    </span>
  );
};

interface VoiceTextFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  value: string | number;
  onValueChange: (val: string) => void;
  voiceMode?: VoiceInputMode;
  replaceOnVoice?: boolean;
  wrapperClassName?: string;
}

export const VoiceTextField: React.FC<VoiceTextFieldProps> = ({
  value,
  onValueChange,
  voiceMode,
  replaceOnVoice,
  wrapperClassName = '',
  className = '',
  type = 'text',
  ...rest
}) => {
  const resolvedMode: VoiceInputMode =
    voiceMode ||
    (type === 'tel'
      ? 'tel'
      : type === 'number'
        ? 'number'
        : type === 'email'
          ? 'email'
          : type === 'search'
            ? 'search'
            : 'text');

  return (
    <div className={`flex items-center gap-1.5 w-full ${wrapperClassName}`}>
      <input
        type={type}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        data-has-voice="true"
        className={`flex-1 min-w-0 ${className}`}
        {...rest}
      />
      <VoiceMicButton
        value={value}
        onValueChange={onValueChange}
        mode={resolvedMode}
        replace={replaceOnVoice}
        size="sm"
      />
    </div>
  );
};

function isDictatableElement(el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) {
    return !el.readOnly && !el.disabled && el.dataset.hasVoice !== 'true';
  }
  if (el instanceof HTMLInputElement) {
    if (el.readOnly || el.disabled || el.dataset.hasVoice === 'true') return false;
    const t = (el.type || 'text').toLowerCase();
    return ['text', 'search', 'tel', 'email', 'number', 'url'].includes(t);
  }
  return false;
}

function setNativeInputValue(el: HTMLInputElement | HTMLTextAreaElement, nextVal: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  nativeSetter?.call(el, nextVal);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Automatic contextual fallback mic for ANY focused text/tel/search/number/textarea
 * across modals, sub-views, or secondary inputs that don't have a static inline mic button.
 */
export const GlobalVoiceDictationBridge: React.FC = () => {
  const [targetRect, setTargetRect] = useState<{ top: number; left: number; height: number } | null>(null);
  const [listening, setListening] = useState(false);
  const [unsupportedMsg, setUnsupportedMsg] = useState<string | null>(null);
  const focusedElRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const baseValueRef = useRef<string>('');
  const blurTimerRef = useRef<number | null>(null);

  const updateRect = () => {
    const el = focusedElRef.current;
    if (!el || !document.body.contains(el)) {
      setTargetRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || r.bottom < 0 || r.top > window.innerHeight) {
      setTargetRect(null);
      return;
    }
    setTargetRect({
      top: r.top + (el instanceof HTMLTextAreaElement ? 6 : Math.max(2, (r.height - 32) / 2)),
      left: Math.min(window.innerWidth - 40, Math.max(4, r.right - 36)),
      height: r.height,
    });
  };

  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      if (blurTimerRef.current) {
        window.clearTimeout(blurTimerRef.current);
        blurTimerRef.current = null;
      }
      if (isDictatableElement(e.target)) {
        if (focusedElRef.current && focusedElRef.current !== e.target && recognitionRef.current) {
          stopDictation();
        }
        focusedElRef.current = e.target;
        updateRect();
      } else {
        const el = e.target as HTMLElement | null;
        if (!el?.closest?.('[data-global-voice-btn="true"]')) {
          focusedElRef.current = null;
          setTargetRect(null);
        }
      }
    };

    const onFocusOut = (e: FocusEvent) => {
      const next = e.relatedTarget as HTMLElement | null;
      if (next?.closest?.('[data-global-voice-btn="true"]')) return;
      blurTimerRef.current = window.setTimeout(() => {
        if (listening) return;
        const active = document.activeElement;
        if (!isDictatableElement(active)) {
          focusedElRef.current = null;
          setTargetRect(null);
        }
      }, 180);
    };

    const onReposition = () => updateRect();

    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    window.addEventListener('scroll', onReposition, true);
    window.addEventListener('resize', onReposition);

    return () => {
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      window.removeEventListener('scroll', onReposition, true);
      window.removeEventListener('resize', onReposition);
      if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
    };
  }, [listening]);

  const stopDictation = () => {
    try {
      recognitionRef.current?.stop?.();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setListening(false);
  };

  useEffect(() => {
    return () => stopDictation();
  }, []);

  const handleGlobalDictate = (e: React.MouseEvent) => {
    e.preventDefault();
    const targetEl = focusedElRef.current;
    if (!targetEl) return;

    if (listening) {
      stopDictation();
      return;
    }

    const SpeechRecognition = getSpeechRecognitionCtor();
    if (!SpeechRecognition) {
      setUnsupportedMsg('Voice typing requires Chrome, Edge, or Safari.');
      window.setTimeout(() => setUnsupportedMsg(null), 2800);
      return;
    }

    if (activeStopHandler) activeStopHandler();

    const mode: VoiceInputMode =
      targetEl instanceof HTMLInputElement
        ? targetEl.type === 'tel'
          ? 'tel'
          : targetEl.type === 'number'
            ? 'number'
            : targetEl.type === 'email'
              ? 'email'
              : targetEl.type === 'search' || (targetEl.placeholder || '').toLowerCase().includes('search')
                ? 'search'
                : 'text'
        : 'text';

    baseValueRef.current = targetEl.value || '';

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.continuous = mode === 'text';
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event: any) => {
      let combinedTranscript = '';
      for (let i = 0; i < event.results.length; i++) {
        combinedTranscript += event.results[i][0].transcript + ' ';
      }
      const nextVal = combineValue(
        baseValueRef.current,
        combinedTranscript,
        mode,
        mode === 'search' || mode === 'tel' || mode === 'number' || mode === 'email'
      );
      setNativeInputValue(targetEl, nextVal);
    };

    recognition.onerror = () => {
      setListening(false);
      recognitionRef.current = null;
    };

    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };

    try {
      recognitionRef.current = recognition;
      activeStopHandler = stopDictation;
      recognition.start();
      setListening(true);
      targetEl.focus();
    } catch {
      setListening(false);
      recognitionRef.current = null;
    }
  };

  if (!targetRect) return null;

  return (
    <div
      data-global-voice-btn="true"
      className="fixed z-50 no-print"
      style={{ top: `${targetRect.top}px`, left: `${targetRect.left}px` }}
    >
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleGlobalDictate}
        title={listening ? 'Stop voice input' : 'Speak into this field'}
        aria-label={listening ? 'Stop voice input' : 'Speak into focused field'}
        className={`w-8 h-8 flex items-center justify-center rounded-lg border shadow-sm cursor-pointer transition-colors ${
          listening
            ? 'border-[#DC2626] bg-[#FEF2F2] text-[#B91C1C]'
            : 'border-[#BBF7D0] bg-[#F0FDF4] text-[#0D6E47] hover:bg-[#DCFCE7]'
        }`}
      >
        {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
      </button>
      {unsupportedMsg && (
        <div className="absolute bottom-full right-0 mb-1 px-2 py-1 rounded bg-[#0C1C12] text-white text-[10px] whitespace-nowrap">
          {unsupportedMsg}
        </div>
      )}
    </div>
  );
};
