import { useEffect, useRef, useState } from 'react';
import { Download, Film, Loader2, Music, Send, Terminal } from 'lucide-react';
import type { SandboxMessage } from '../types/bot';
import { formatBytes, formatTimeShort } from '../utils/formatters';

interface TelegramSandboxViewProps {
  prefillUrl: string | null;
  onClearPrefill: () => void;
  botDisplayName: string;
}

const BOT_AVATAR_URL = '/src/assets/images/bot_emblem_avatar_1795808731805.jpg';

const INITIAL_MESSAGES: SandboxMessage[] = [
  {
    id: 'welcome_0',
    sender: 'bot',
    timestamp: Date.now(),
    text: 'مرحباً بك في محاكي بوت تيليجرام المباشر. أرسل أي رابط من YouTube أو TikTok أو Instagram أو X أو جرب الأمر /start لرؤية استجابة البوت الحقيقية وتنزيل الملفات فوراً.',
    metaLine: 'جاهز لاستقبال الروابط والأوامر',
    buttons: [
      [
        { text: 'بدء التشغيل /start', callbackData: 'cmd:/start' },
        { text: 'ضبط الجودة /quality', callbackData: 'cmd:/quality' },
      ],
    ],
  },
];

export function TelegramSandboxView({
  prefillUrl,
  onClearPrefill,
  botDisplayName,
}: TelegramSandboxViewProps) {
  const [messages, setMessages] = useState<SandboxMessage[]>(INITIAL_MESSAGES);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [activeCallback, setActiveCallback] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (prefillUrl) {
      setInputText(prefillUrl);
      onClearPrefill();
    }
  }, [prefillUrl, onClearPrefill]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending, activeCallback]);

  async function sendUserText(textToSend: string) {
    const trimmed = textToSend.trim();
    if (!trimmed || sending) return;

    const userMsg: SandboxMessage = {
      id: `user_${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp: Date.now(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputText('');
    setSending(true);

    try {
      const res = await fetch('/api/sandbox/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            sender: 'bot',
            timestamp: Date.now(),
            text: data.error || 'تعذر معالجة الطلب.',
          },
        ]);
      } else if (Array.isArray(data.messages)) {
        setMessages((prev) => [...prev, ...(data.messages as SandboxMessage[])]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          sender: 'bot',
          timestamp: Date.now(),
          text: 'تعذر الاتصال بخادم البوت.',
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  async function handleInlineButton(callbackData: string) {
    if (callbackData.startsWith('cmd:')) {
      await sendUserText(callbackData.slice(4));
      return;
    }

    if (activeCallback) return;
    setActiveCallback(callbackData);

    try {
      const res = await fetch('/api/sandbox/callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callbackData }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `cb_err_${Date.now()}`,
            sender: 'bot',
            timestamp: Date.now(),
            text: data.error || 'فشل تنفيذ الأمر.',
          },
        ]);
      } else if (data.message) {
        setMessages((prev) => [...prev, data.message as SandboxMessage]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `cb_err_${Date.now()}`,
          sender: 'bot',
          timestamp: Date.now(),
          text: 'حدث خطأ أثناء تنفيذ التنزيل.',
        },
      ]);
    } finally {
      setActiveCallback(null);
    }
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col h-[700px]">
      {/* Chat Header */}
      <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4 bg-white">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg overflow-hidden bg-slate-800 border border-slate-200 shrink-0 flex items-center justify-center">
            {!avatarError ? (
              <img
                src={BOT_AVATAR_URL}
                alt={botDisplayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <Send className="w-4 h-4 text-white" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 truncate">{botDisplayName}</h2>
            <p className="text-xs text-slate-500">محاكي متصل بمحرك التنزيل الفعلي</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {['/start', '/quality', '/help'].map((cmd) => (
            <button
              key={cmd}
              type="button"
              disabled={sending}
              onClick={() => void sendUserText(cmd)}
              className="px-2.5 py-1 text-xs font-mono text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
              dir="ltr"
            >
              {cmd}
            </button>
          ))}
        </div>
      </div>

      {/* Chat Messages Area */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50">
        {messages.map((msg) => {
          const isUser = msg.sender === 'user';
          return (
            <div key={msg.id} className={`flex flex-col ${isUser ? 'items-start' : 'items-end'}`}>
              <div
                className={`max-w-xl rounded-xl px-4 py-3 border ${
                  isUser
                    ? 'bg-sky-600 text-white border-sky-700'
                    : 'bg-white text-slate-900 border-slate-200'
                }`}
              >
                {msg.thumbnail && (
                  <div className="mb-2.5 rounded-lg overflow-hidden border border-slate-200 aspect-video max-h-44 bg-slate-100">
                    <img
                      src={msg.thumbnail}
                      alt="معاينة"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                <p className="text-sm whitespace-pre-line leading-relaxed">{msg.text}</p>

                {msg.metaLine && (
                  <p className={`text-xs mt-1.5 ${isUser ? 'text-sky-100' : 'text-slate-500'}`}>
                    {msg.metaLine}
                  </p>
                )}

                {msg.attachment && (
                  <div className="mt-3 p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {msg.attachment.format === 'MP3' || msg.attachment.format === 'M4A' ? (
                        <Music className="w-5 h-5 text-sky-600 shrink-0" />
                      ) : (
                        <Film className="w-5 h-5 text-sky-600 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 truncate" title={msg.attachment.fileName}>
                          {msg.attachment.fileName}
                        </div>
                        <div className="text-xs font-mono text-slate-500 tabular-nums" dir="ltr">
                          {msg.attachment.format} · {formatBytes(msg.attachment.fileSizeBytes)}
                        </div>
                      </div>
                    </div>
                    <a
                      href={msg.attachment.downloadUrl}
                      download={msg.attachment.fileName}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md inline-flex items-center gap-1.5 shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تنزيل</span>
                    </a>
                  </div>
                )}

                <div className={`text-[11px] font-mono tabular-nums mt-1.5 ${isUser ? 'text-sky-100' : 'text-slate-400'}`}>
                  {formatTimeShort(msg.timestamp)}
                </div>
              </div>

              {/* Telegram Inline Keyboard Buttons */}
              {msg.buttons && msg.buttons.length > 0 && (
                <div className="mt-1.5 max-w-xl w-full space-y-1.5">
                  {msg.buttons.map((row, rIdx) => (
                    <div key={rIdx} className="grid grid-cols-2 gap-1.5">
                      {row.map((btn) => {
                        const isBusy = activeCallback === btn.callbackData;
                        return (
                          <button
                            key={btn.callbackData}
                            type="button"
                            disabled={Boolean(activeCallback)}
                            onClick={() => void handleInlineButton(btn.callbackData)}
                            className="px-3 py-2 text-xs font-medium text-sky-700 bg-white hover:bg-sky-50 border border-slate-200 hover:border-sky-300 rounded-lg transition-colors flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
                          >
                            {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                            <span className="truncate">{btn.text}</span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {(sending || activeCallback) && (
          <div className="flex justify-end">
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 inline-flex items-center gap-2 text-xs text-slate-600">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600" />
              <span>{activeCallback ? 'جاري تنزيل الملف ومعالجته على الخادم...' : 'جاري تحليل الرابط واستخراج الجودات...'}</span>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Chat Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendUserText(inputText);
        }}
        className="p-3.5 border-t border-slate-200 bg-white flex items-center gap-2.5"
      >
        <div className="relative flex-1">
          <Terminal className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            dir="auto"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="أرسل رابط فيديو (YouTube, TikTok, Instagram, X) أو أمر مثل /start..."
            className="w-full h-10 pr-9 pl-3 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-sky-600 focus:bg-white"
          />
        </div>
        <button
          type="submit"
          disabled={sending || !inputText.trim()}
          className="h-10 px-4 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Send className="w-4 h-4" />
          <span>إرسال</span>
        </button>
      </form>
    </div>
  );
}
