import { motion, AnimatePresence } from 'framer-motion';
import { useState, useRef, useEffect, useMemo } from 'react';
import { Send, Mic, Sparkles, Plus, Square, Download, Share, CheckCircle2, RefreshCw, Edit2, Volume2, Loader2 } from 'lucide-react';
import { useChatStore } from '../../lib/chatStore';
import type { Message } from '../../lib/chatStore';
import MathMarkdown from './MathMarkdown';
import { getApiBaseUrl, getAuthHeaders } from '../../lib/api';
import { pushNotification } from '../../lib/notificationStore';
import { isAnnaAgentAvailable, getOrCreateAnnaSession, runAnnaTurn } from '../../lib/annaAgentService';
import { buildLocalTutorChatReply } from '../../lib/offlinePhysicsTutor';

interface SpeechRecognitionResultItem {
  transcript: string;
}
interface SpeechRecognitionResultList {
  length: number;
  [index: number]: {
    isFinal: boolean;
    [index: number]: SpeechRecognitionResultItem;
  };
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export default function AITutorPanel() {
  const { chats = [], activeChatId, addMessage, updateMessage, createNewChat, setMessages, setSessionUuid, botName, botVoiceURI } = useChatStore();
  const currentChat = chats.find(c => c.id === activeChatId);
  const messages = useMemo(() => currentChat?.messages || [], [currentChat?.messages]);

  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<number | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [showCopied, setShowCopied] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState<number | null>(null);
  const [editInput, setEditInput] = useState('');
  const [kgPopup, setKgPopup] = useState('');
  
  // Pedagogical modes and student level
  type TutorModeType = 'guided_learning' | 'hint' | 'explain' | 'quiz' | 'experiment_analysis' | 'revision';
  type StudentLevelType = 'beginner' | 'intermediate' | 'advanced';
  const [selectedMode, setSelectedMode] = useState<TutorModeType>('guided_learning');
  const [selectedLevel, setSelectedLevel] = useState<StudentLevelType>('intermediate');

  // Phase 2: Engagement Tracker States
  const [engagementState, setEngagementState] = useState<'FOCUSED' | 'CONFUSED' | 'DISENGAGED' | null>(null);
  const [showNudge, setShowNudge] = useState(false);
  const disengagedTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [liveLabContext, setLiveLabContext] = useState<{ type: string; speed?: number } | null>(null);

  useEffect(() => {
    try {
      const stored = localStorage.getItem('neurolab_experiment_state');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed?.current_metrics) {
          setLiveLabContext({
            type: parsed.experiment_type || 'Pendulum',
            speed: parsed.current_metrics.speed,
          });
        }
      }
    } catch {
      /* ignore */
    }
  }, []);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      pushNotification(`Attached: ${file.name}`, 'info');
      setInput((prev) => prev + (prev ? '\n' : '') + `[Attached File: ${file.name}] `);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Initialize new chat if none exists
  useEffect(() => {
    if (!activeChatId) {
      createNewChat();
    }
  }, [activeChatId, createNewChat]);

  const messagesContainerRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
    }
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Setup Speech Recognition
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const windowWithSpeech = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
      const SpeechRecognition = windowWithSpeech.SpeechRecognition || windowWithSpeech.webkitSpeechRecognition;
      if (SpeechRecognition) {
        recognitionRef.current = new SpeechRecognition();
        recognitionRef.current.continuous = true;
        recognitionRef.current.interimResults = true;

        recognitionRef.current.onresult = (event: SpeechRecognitionEventLike) => {
          let currentTranscript = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            if (event.results[i].isFinal) {
              currentTranscript += event.results[i][0].transcript + ' ';
            } else {
              currentTranscript += event.results[i][0].transcript;
            }
          }
          setInput((prev) => prev + currentTranscript);
        };

        recognitionRef.current.onerror = (event: { error: string }) => {
          console.error('Speech recognition error', event.error);
          setIsListening(false);
        };

        recognitionRef.current.onend = () => {
          setIsListening(false);
        };
      }
    }
  }, []);

  const handleSendRef = useRef<() => void>(() => {});
  const isTypingRef = useRef(isTyping);
  isTypingRef.current = isTyping;

  // Handle Engagement States
  useEffect(() => {
    if (engagementState === 'DISENGAGED') {
      disengagedTimerRef.current = setTimeout(() => {
        setShowNudge(true);
      }, 8000);
    } else {
      setShowNudge(false);
      if (disengagedTimerRef.current) clearTimeout(disengagedTimerRef.current);
    }

    if (engagementState === 'CONFUSED' && !isTypingRef.current) {
      // Automatically ask the agent to simplify
      setInput("[SYSTEM: CONFUSED_USER]");
      setTimeout(() => handleSendRef.current(), 500);
      setEngagementState(null); // Reset
    }

    return () => {
      if (disengagedTimerRef.current) clearTimeout(disengagedTimerRef.current);
    };
  }, [engagementState]);

  const toggleListen = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
    } else {
      if (recognitionRef.current) {
        recognitionRef.current.start();
        setIsListening(true);
      } else {
        pushNotification("Microphone speech recognition is not supported in this environment.", "info");
      }
    }
  };

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsTyping(false);
    setStreamingMessageId(null);
  };

  const handleDownload = () => {
    if (!currentChat) return;
    let content = `# ${currentChat.title}\n\n`;
    messages.forEach(m => {
      content += `### ${m.sender === 'user' ? 'You' : botName}\n${m.text}\n\n`;
    });
    const blob = new Blob([content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentChat.title.replace(/\s+/g, '_')}_transcript.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleShare = () => {
    if (!currentChat) return;
    let content = `Chat with ${botName}:\n\n`;
    messages.forEach(m => {
      content += `${m.sender === 'user' ? 'You' : botName}: ${m.text}\n\n`;
    });
    navigator.clipboard.writeText(content).then(() => {
      setShowCopied(true);
      setTimeout(() => setShowCopied(false), 2000);
    });
  };

  const handleSpeak = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    // Clean markdown bold/italic asterisks before speaking
    const cleanText = text.replace(/[*#]/g, '');
    const isHindi = /[\u0900-\u097F]/.test(cleanText);
    const isSpanish = /[áéíóúñ¿¡]/i.test(cleanText);
    const isFrench = /[àâçéèêëîïôûùüÿœæ]/i.test(cleanText);

    let speechLang = 'en-US';
    if (isHindi) speechLang = 'hi-IN';
    else if (isSpanish) speechLang = 'es-ES';
    else if (isFrench) speechLang = 'fr-FR';

    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = speechLang;

    const voices = window.speechSynthesis.getVoices();
    let targetVoice: SpeechSynthesisVoice | null = null;

    if (isHindi) {
      targetVoice = voices.find(v => {
        const l = v.lang.toLowerCase();
        const n = v.name.toLowerCase();
        const isH = l.startsWith('hi') || l.includes('hi-') || l.includes('hi_');
        const isHN = n.includes('hindi') || n.includes('swara') || n.includes('madhur') || n.includes('kalpana') || n.includes('hemant');
        return (isH || isHN) && !l.startsWith('en');
      }) || null;
    } else if (isSpanish) {
      targetVoice = voices.find(v => v.lang.toLowerCase().startsWith('es')) || null;
    } else if (isFrench) {
      targetVoice = voices.find(v => v.lang.toLowerCase().startsWith('fr')) || null;
    } else if (botVoiceURI) {
      targetVoice = voices.find(v => v.voiceURI === botVoiceURI) || null;
    }

    if (targetVoice) {
      utterance.voice = targetVoice;
    }

    window.speechSynthesis.speak(utterance);
  };

  const handleSend = async (regenerateMessageId?: number, editMessagePayload?: { id: number, newText: string }) => {
    if (!activeChatId) return;

    let userPrompt = input;
    let historyToUse = messages;
    let targetAiMessageId: number | null = null;

    if (editMessagePayload) {
      const index = messages.findIndex(m => m.id === editMessagePayload.id);
      if (index === -1) return;
      userPrompt = editMessagePayload.newText;
      
      const truncated = messages.slice(0, index);
      setMessages(activeChatId, truncated);
      historyToUse = truncated;
      
      const userMessage: Message = {
        id: Date.now(),
        text: userPrompt,
        sender: 'user',
        timestamp: new Date().toISOString(),
      };
      addMessage(activeChatId, userMessage);
    } else if (typeof regenerateMessageId === 'number') {
      const index = messages.findIndex(m => m.id === regenerateMessageId);
      if (index === -1) return;
      for (let i = index - 1; i >= 0; i--) {
        if (messages[i].sender === 'user') {
          userPrompt = messages[i].text;
          break;
        }
      }
      historyToUse = messages.slice(0, index);
      targetAiMessageId = regenerateMessageId;
      updateMessage(activeChatId, targetAiMessageId, ""); // clear text
    } else {
      if (!input.trim()) return;
      if (isListening) toggleListen();

      const userMessage: Message = {
        id: Date.now(),
        text: userPrompt,
        sender: 'user',
        timestamp: new Date().toISOString(),
      };
      addMessage(activeChatId, userMessage);
      setInput('');
    }

    setIsTyping(true);
    abortControllerRef.current = new AbortController();

    const formattedHistory = historyToUse.map(msg => ({
      role: msg.sender === 'ai' ? 'assistant' : 'user',
      content: msg.text
    }));

    try {

      let experimentState = null;
      try {
        const stored = localStorage.getItem('neurolab_experiment_state');
        if (stored) experimentState = JSON.parse(stored);
      } catch {
        /* ignore invalid local storage state */
      }

      const aiMessageId = targetAiMessageId || (Date.now() + 1);
      
      if (!targetAiMessageId) {
        const initialAiMessage: Message = {
          id: aiMessageId,
          text: '',
          sender: 'ai',
          timestamp: new Date().toISOString()
        };
        addMessage(activeChatId, initialAiMessage);
      }
      
      setIsTyping(false);
      setStreamingMessageId(aiMessageId);

      // ── Anna Host Agent Runtime Integration ──
      // Reuses the active session across turns; restores across page refreshes via app_session_uuid
      if (isAnnaAgentAvailable()) {
        try {
          const isFollowUp = historyToUse.length > 0;
          const session = await getOrCreateAnnaSession(
            activeChatId,
            currentChat?.app_session_uuid,
            (uuid) => setSessionUuid(activeChatId, uuid)
          );

          if (session) {
            let fullText = '';
            await runAnnaTurn(
              session,
              userPrompt,
              isFollowUp,
              experimentState,
              (chunk) => {
                fullText += chunk;
                updateMessage(activeChatId, aiMessageId, fullText);
              }
            );
            if (fullText.trim()) {
              return;
            }
          }
        } catch (annaErr) {
          console.warn('[AnnaAgent] Host agent turn failed; falling back to backend stream:', annaErr);
        }
      }

      const apiHost = getApiBaseUrl();
      const headers = await getAuthHeaders();

      const response = await fetch(`${apiHost}/api/tutor/chat/stream`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          prompt: userPrompt,
          history: formattedHistory,
          experiment_state: experimentState,
          mode: selectedMode,
          student_level: selectedLevel,
        }),
        signal: abortControllerRef.current.signal
      });

      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

      const reader = response.body?.getReader();
      const decoder = new TextDecoder('utf-8');
      
      let fullText = '';
      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          
          const chunk = decoder.decode(value, { stream: true });
          const lines = chunk.split('\n');

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              try {
                const data = JSON.parse(line.substring(6));
                if (data.text) {
                  fullText += data.text;
                  updateMessage(activeChatId, aiMessageId, fullText);
                }
                if (data.evaluation) {
                  const evalRes = data.evaluation;
                  if (evalRes?.is_correct) {
                    pushNotification(`Mastery Validated: ${evalRes.concept}`, 'xp');
                  }
                }
                if (data.kg_update) {
                  setKgPopup(data.kg_update);
                  setTimeout(() => setKgPopup(''), 4000);
                }
              } catch {
                /* ignore partial stream chunks */
              }
            }
          }
        }
      }

      if (!fullText.trim()) {
        throw new Error('Backend tutor returned empty stream');
      }

    } catch (error: unknown) {
      const err = error as { name?: string; message?: string };
      if (err?.name === 'AbortError') {
        console.log('Stream aborted');
      } else {
        console.warn('Tutor chat remote backends unavailable; using offline physics tutor:', error);
        let expState = null;
        try {
          const stored = localStorage.getItem('neurolab_experiment_state');
          if (stored) expState = JSON.parse(stored);
        } catch {
          /* ignore */
        }
        const fallbackReply = buildLocalTutorChatReply(
          userPrompt,
          expState,
          selectedMode,
          formattedHistory,
        );
        if (targetAiMessageId) {
          updateMessage(activeChatId, targetAiMessageId, fallbackReply);
        } else {
          const latestMsgs = useChatStore.getState().chats.find((c) => c.id === activeChatId)?.messages || [];
          const lastAi = [...latestMsgs].reverse().find((m) => m.sender === 'ai' && !m.text.trim());
          if (lastAi) {
            updateMessage(activeChatId, lastAi.id, fallbackReply);
          } else {
            addMessage(activeChatId, {
              id: Date.now() + 2,
              text: fallbackReply,
              sender: 'ai',
              timestamp: new Date().toISOString(),
            });
          }
        }
      }
    } finally {
      setIsTyping(false);
      setStreamingMessageId(null);
      abortControllerRef.current = null;
    }
  };
  handleSendRef.current = handleSend;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`;
  };

  return (
    <div className="flex-1 w-full h-full flex flex-col relative bg-ambient-glow bg-[#070714]">
      
      {/* Top Bar (Optional Model Selector & Actions) */}
      <div className="absolute top-0 left-0 right-0 h-14 flex items-center justify-between px-4 z-10 glass border-b-0">
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-gray-300 font-semibold text-lg ml-12">
          {botName} <span className="text-gray-500 text-sm font-normal">v2.5</span>
          {engagementState && (
            <span className={`ml-3 text-[10px] px-2 py-0.5 rounded-full uppercase tracking-widest font-bold border ${
              engagementState === 'FOCUSED' ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' :
              engagementState === 'CONFUSED' ? 'bg-amber-500/20 text-amber-400 border-amber-500/30' :
              'bg-red-500/20 text-red-400 border-red-500/30'
            }`}>
              {engagementState}
            </span>
          )}
          {liveLabContext && (
            <span className="hidden sm:inline-flex items-center gap-1.5 ml-2 text-[10px] px-2.5 py-0.5 rounded-full font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
              Live Lab Synced ({liveLabContext.type})
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-gray-500 uppercase font-bold tracking-wider mr-2 hidden md:inline-block">Webcam Simulator:</span>
          
          <div className="relative group">
            <button 
              onClick={() => setEngagementState('CONFUSED')}
              className="px-2 py-1 bg-amber-500/20 text-amber-400 rounded-lg text-[10px] font-bold border border-amber-500/30 hover:bg-amber-500/30 transition-colors"
            >
              Confused
            </button>
            <div className="absolute top-full mt-3 right-0 w-64 p-3 bg-[#12121a] border border-white/10 rounded-xl shadow-[0_10px_30px_rgba(0,0,0,0.5)] opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 z-50 pointer-events-none translate-y-2 group-hover:translate-y-0">
              <div className="absolute -top-2 right-4 w-4 h-4 bg-[#12121a] border-t border-l border-white/10 transform rotate-45"></div>
              <p className="text-xs text-gray-300 leading-relaxed relative z-10">Simulates the student looking <span className="text-amber-400 font-semibold">confused</span>. The AI will instantly pause and simplify the topic.</p>
            </div>
          </div>

          <div className="relative group">
            <button 
              onClick={() => setEngagementState('DISENGAGED')}
              className="px-2 py-1 bg-red-500/20 text-red-400 rounded-lg text-[10px] font-bold border border-red-500/30 hover:bg-red-500/30 transition-colors"
            >
              Look Away
            </button>
            <div className="absolute top-full mt-3 right-0 w-64 p-3 bg-[#12121a] border border-white/10 rounded-xl shadow-[0_10px_30px_rgba(0,0,0,0.5)] opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 z-50 pointer-events-none translate-y-2 group-hover:translate-y-0">
              <div className="absolute -top-2 right-4 w-4 h-4 bg-[#12121a] border-t border-l border-white/10 transform rotate-45"></div>
              <p className="text-xs text-gray-300 leading-relaxed relative z-10">Simulates the student <span className="text-red-400 font-semibold">looking away</span>. After 8 seconds, the AI will nudge them to focus.</p>
            </div>
          </div>

          <div className="relative group">
            <button 
              onClick={() => {
                setEngagementState('FOCUSED');
                setInput("[SYSTEM: ENGAGEMENT_SPIKE]");
                setTimeout(() => handleSend(), 100);
              }}
              className="px-2 py-1 bg-cyan-500/20 text-cyan-400 rounded-lg text-[10px] font-bold border border-cyan-500/30 hover:bg-cyan-500/30 transition-colors"
            >
              Lean In
            </button>
            <div className="absolute top-full mt-3 right-0 w-64 p-3 bg-[#12121a] border border-white/10 rounded-xl shadow-[0_10px_30px_rgba(0,0,0,0.5)] opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 z-50 pointer-events-none translate-y-2 group-hover:translate-y-0">
              <div className="absolute -top-2 right-4 w-4 h-4 bg-[#12121a] border-t border-l border-white/10 transform rotate-45"></div>
              <p className="text-xs text-gray-300 leading-relaxed relative z-10">Simulates the student <span className="text-cyan-400 font-semibold">leaning in</span>. The AI will immediately dive deeper into the topic.</p>
            </div>
          </div>
          {messages.length > 0 && (
            <>
              <button 
                onClick={handleDownload}
                className="p-2 text-gray-400 hover:text-cyan-400 hover:bg-white/5 rounded-lg transition-colors"
                title="Download Chat"
              >
                <Download className="w-5 h-5" />
              </button>
              <button 
                onClick={handleShare}
                className="p-2 text-gray-400 hover:text-cyan-400 hover:bg-white/5 rounded-lg transition-colors relative"
                title="Share Chat"
              >
                {showCopied ? <CheckCircle2 className="w-5 h-5 text-green-400" /> : <Share className="w-5 h-5" />}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Messages Area */}
      <div ref={messagesContainerRef} className="flex-1 overflow-y-auto w-full pt-16 pb-32">
        <div className="max-w-3xl mx-auto px-4 flex flex-col space-y-6">
          <AnimatePresence>
            {messages.filter(m => !m.text.startsWith('[SYSTEM:')).map((message) => (
              <motion.div
                key={message.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className={`flex gap-4 w-full ${message.sender === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {message.sender === 'ai' && (
                  <div className="w-8 h-8 rounded-full border border-white/10 flex flex-shrink-0 items-center justify-center bg-white">
                    <Sparkles className="w-5 h-5 text-black" />
                  </div>
                )}
                <div
                  className={`text-[15px] leading-relaxed max-w-[85%] ${
                    message.sender === 'user'
                      ? 'glass text-gray-100 px-5 py-2.5 rounded-3xl group'
                      : 'text-gray-100 py-1 group'
                  }`}
                >
                  {editingMessageId === message.id ? (
                    <div className="flex flex-col gap-2 min-w-[250px]">
                      <textarea
                        value={editInput}
                        onChange={(e) => setEditInput(e.target.value)}
                        className="w-full bg-black/40 text-white rounded-lg p-2 text-sm focus:outline-none border border-cyan-500/30 resize-none min-h-[80px]"
                      />
                      <div className="flex justify-end gap-2">
                        <button 
                          onClick={() => setEditingMessageId(null)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/5 hover:bg-white/10 text-gray-300 transition-colors"
                        >
                          Cancel
                        </button>
                        <button 
                          onClick={() => {
                            setEditingMessageId(null);
                            handleSend(undefined, { id: message.id, newText: editInput });
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 text-black hover:bg-cyan-400 transition-colors"
                        >
                          Save & Submit
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="relative">
                      {message.sender === 'ai' ? (
                        <MathMarkdown
                          content={message.text}
                          isStreaming={streamingMessageId === message.id}
                        />
                      ) : (
                        <p className="whitespace-pre-wrap">{message.text}</p>
                      )}
                      
                      {message.sender === 'user' && (
                        <div className="absolute -left-10 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button 
                            onClick={() => {
                              setEditingMessageId(message.id);
                              setEditInput(message.text);
                            }}
                            className="p-1.5 bg-black/40 hover:bg-black/60 rounded-full border border-white/5 text-gray-400 hover:text-cyan-400 transition-colors shadow-sm"
                            title="Edit message"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  
                  {message.sender === 'ai' && (
                    <div className="opacity-0 group-hover:opacity-100 transition-opacity mt-2 flex gap-2">
                      <button 
                        onClick={() => handleSend(message.id)}
                        className="flex items-center gap-1.5 px-2 py-1 bg-white/5 hover:bg-white/10 rounded-md text-[10px] text-gray-400 hover:text-cyan-400 font-medium transition-colors border border-white/5"
                        title="Regenerate response"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Regenerate
                      </button>
                      <button 
                        onClick={() => handleSpeak(message.text)}
                        className="flex items-center gap-1.5 px-2 py-1 bg-white/5 hover:bg-white/10 rounded-md text-[10px] text-gray-400 hover:text-cyan-400 font-medium transition-colors border border-white/5"
                        title="Read aloud"
                      >
                        <Volume2 className="w-3 h-3" />
                        Read Aloud
                      </button>
                    </div>
                  )}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>

          {messages.length === 0 && (
            <div className="flex flex-col items-center justify-center min-h-[50vh] w-full max-w-2xl mx-auto px-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.5 }}
                className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-cyan-500 to-blue-600 flex items-center justify-center mb-6 shadow-lg shadow-cyan-500/20"
              >
                <Sparkles className="w-8 h-8 text-white" />
              </motion.div>
              <motion.h2 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="text-3xl font-bold text-white mb-10 text-center"
              >
                How can I help you today?
              </motion.h2>

              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.4 }}
                className="grid grid-cols-1 md:grid-cols-2 gap-3 w-full"
              >
                {[
                  { title: 'Explain Quantum Computing', desc: 'Break down qubits and superposition simply' },
                  { title: 'Help debug my Python code', desc: 'Find logic errors in my data science script' },
                  { title: 'Brainstorm project ideas', desc: 'For my final year Machine Learning project' },
                  { title: 'Review my resume', desc: 'For an AI Engineering internship role' }
                ].map((topic, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      const fullText = `${topic.title}: ${topic.desc}`;
                      setInput(fullText);
                      if (inputRef.current) {
                        inputRef.current.focus();
                      }
                    }}
                    className="flex flex-col text-left p-4 rounded-xl bg-[#12121a]/50 border border-white/5 hover:bg-[#12121a] hover:border-cyan-500/30 transition-all group"
                  >
                    <span className="text-sm font-medium text-gray-200 group-hover:text-cyan-400">{topic.title}</span>
                    <span className="text-xs text-gray-500 mt-1">{topic.desc}</span>
                  </button>
                ))}
              </motion.div>
            </div>
          )}

          {isTyping && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex gap-4 w-full justify-start"
            >
              <div className="w-8 h-8 rounded-full border border-white/10 flex items-center justify-center bg-white">
                <Sparkles className="w-5 h-5 text-black" />
              </div>
              <div className="bg-[#12121a]/80 border border-white/5 rounded-3xl px-5 py-2.5 flex flex-col gap-2 min-w-[200px]">
                <div className="flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
                  <span className="text-xs text-cyan-400 font-semibold uppercase tracking-wider">Thinking</span>
                </div>
                <div className="flex flex-col gap-1.5">
                  <div className="h-2 bg-white/10 rounded w-full animate-pulse" />
                  <div className="h-2 bg-white/10 rounded w-3/4 animate-pulse" />
                  <div className="h-2 bg-white/10 rounded w-5/6 animate-pulse" />
                </div>
              </div>
            </motion.div>
          )}
          <div ref={messagesEndRef} className="h-4" />
        </div>
      </div>

      <AnimatePresence>
        {kgPopup && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.9 }}
            className="absolute bottom-24 left-1/2 -translate-x-1/2 z-50 bg-gradient-to-r from-emerald-500/20 to-cyan-500/20 border border-emerald-500/50 text-white px-6 py-3 rounded-full shadow-[0_0_20px_rgba(16,185,129,0.3)] backdrop-blur-md flex items-center gap-3"
          >
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            <span className="font-semibold text-sm">{kgPopup}</span>
          </motion.div>
        )}
        
        {showNudge && (
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            className="absolute top-20 left-1/2 -translate-x-1/2 z-50 bg-gradient-to-r from-blue-900/80 to-purple-900/80 border border-blue-500/50 text-white px-6 py-3 rounded-2xl shadow-xl backdrop-blur-md flex items-center gap-3 cursor-pointer"
            onClick={() => setEngagementState('FOCUSED')}
          >
            <div className="w-8 h-8 rounded-full bg-blue-500/30 flex items-center justify-center animate-pulse">
              <Sparkles className="w-4 h-4 text-blue-300" />
            </div>
            <div>
              <p className="font-semibold text-sm text-blue-100">Are you still there?</p>
              <p className="text-xs text-blue-300">I noticed you stepped away. Click to resume.</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Input Area */}
      <div className="relative w-full p-4 glass border-t border-white/5 z-10 pt-3 pb-6 shrink-0">
        <div className="max-w-3xl mx-auto w-full relative flex flex-col gap-2">
          {/* Pedagogical Mode & Student Level Bar */}
          <div className="flex items-center justify-between gap-2 overflow-x-auto pb-1 scrollbar-none text-xs">
            <div className="flex items-center gap-1.5 flex-nowrap">
              <span className="text-[10px] text-gray-500 uppercase font-bold tracking-wider mr-1">Mode:</span>
              {[
                { id: 'guided_learning', label: 'Guided' },
                { id: 'hint', label: 'Hint' },
                { id: 'explain', label: 'Explain' },
                { id: 'quiz', label: 'Quiz' },
                { id: 'experiment_analysis', label: 'Lab Analysis' },
                { id: 'revision', label: 'Revision' },
              ].map(m => (
                <button
                  key={m.id}
                  onClick={() => setSelectedMode(m.id as TutorModeType)}
                  className={`px-2.5 py-0.5 rounded-full text-xs font-medium transition-all ${
                    selectedMode === m.id
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-[0_0_10px_rgba(6,182,212,0.2)]'
                      : 'bg-white/5 text-gray-400 hover:text-gray-200 hover:bg-white/10 border border-transparent'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 flex-nowrap shrink-0">
              <span className="text-[10px] text-gray-500 uppercase font-bold tracking-wider mr-1">Level:</span>
              {(['beginner', 'intermediate', 'advanced'] as const).map(lvl => (
                <button
                  key={lvl}
                  onClick={() => setSelectedLevel(lvl)}
                  className={`px-2 py-0.5 rounded text-[11px] capitalize transition-all ${
                    selectedLevel === lvl
                      ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40 font-semibold'
                      : 'text-gray-500 hover:text-gray-300'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-[#12121a]/90 backdrop-blur-md rounded-[24px] pl-4 pr-2 py-2 flex items-end shadow-[0_0_15px_rgba(0,255,255,0.05)] border border-white/10">
            <input 
              type="file" 
              ref={fileInputRef} 
              className="hidden" 
              onChange={handleFileSelect} 
            />
            <button 
              onClick={() => fileInputRef.current?.click()}
              className="p-2 mr-1 rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-colors flex-shrink-0 mb-1"
            >
              <Plus className="w-5 h-5" />
            </button>
            <textarea
              ref={inputRef}
              value={input}
              onChange={handleInput}
              onKeyDown={handleKeyDown}
              placeholder="Ask me anything..."
              rows={1}
              className="flex-1 max-h-[200px] bg-transparent text-white placeholder-gray-400 resize-none focus:outline-none py-3 text-[15px] scrollbar-thin scrollbar-thumb-white/20 scrollbar-track-transparent"
              style={{ minHeight: '44px' }}
            />
            <div className="flex gap-1 ml-2 mb-1 flex-shrink-0">
              {isTyping || streamingMessageId !== null ? (
                <button
                  onClick={handleStop}
                  aria-label="Stop response"
                  className="w-8 h-8 rounded-full bg-red-500/20 text-red-500 flex items-center justify-center hover:bg-red-500/30 transition-colors shadow-md"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              ) : input.trim() ? (
                <button
                  onClick={() => handleSend()}
                  className="w-8 h-8 rounded-full bg-gradient-to-r from-cyan-500 to-blue-500 text-white flex items-center justify-center hover:opacity-90 transition-opacity shadow-md shadow-cyan-500/20"
                >
                  <Send className="w-4 h-4 ml-0.5" />
                </button>
              ) : (
                <button 
                  onClick={toggleListen}
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                    isListening ? 'bg-red-500/20 text-red-500 animate-pulse' : 'text-gray-400 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Mic className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>
          <p className="text-center text-xs text-gray-500 mt-3 font-medium">
            {botName} can make mistakes. Check important information.
          </p>
        </div>
      </div>
    </div>
  );
}
