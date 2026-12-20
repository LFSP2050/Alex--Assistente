"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  onTranscript: (text: string) => void;
  latestReply: string;
};

export default function VoiceControls({ onTranscript, latestReply }: Props) {
  const recognitionRef = useRef<any>(null);
  const [recognitionAvailable, setRecognitionAvailable] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const w = window as any;
    setRecognitionAvailable(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => {
      try { recognitionRef.current?.stop(); } catch {}
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  function toggleListening() {
    if (listening) {
      try { recognitionRef.current?.stop(); } catch {}
      setListening(false);
      return;
    }
    const w = window as any;
    const Recognition = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Recognition) {
      setNotice("O reconhecimento de voz não está disponível neste navegador. Usa o microfone do teclado do iPhone para ditar.");
      return;
    }
    try {
      const recognition = new Recognition();
      recognition.lang = "pt-PT";
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onstart = () => { setListening(true); setNotice("Estou a ouvir…"); };
      recognition.onresult = (event: any) => {
        const transcript = String(event.results?.[0]?.[0]?.transcript || "").trim();
        if (transcript) {
          onTranscript(transcript);
          setNotice("Texto reconhecido. Revê e envia a mensagem.");
        } else {
          setNotice("Não consegui reconhecer a frase. Tenta novamente.");
        }
      };
      recognition.onerror = (event: any) => {
        const reason = event.error === "not-allowed" ? "Permite o acesso ao microfone nas definições do Safari." :
          event.error === "no-speech" ? "Não detetei voz. Tenta novamente." :
          "O reconhecimento de voz falhou (" + String(event.error || "erro") + ").";
        setNotice(reason);
        setListening(false);
      };
      recognition.onend = () => setListening(false);
      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setListening(false);
      setNotice("Não foi possível iniciar o microfone. Confirma a permissão do Safari.");
    }
  }

  function speakLatest() {
    if (!latestReply.trim() || !("speechSynthesis" in window)) {
      setNotice("A leitura em voz alta não está disponível neste dispositivo.");
      return;
    }
    if (speaking || window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(latestReply);
    utterance.lang = "pt-PT";
    utterance.rate = 1;
    utterance.pitch = 1;
    const voices = window.speechSynthesis.getVoices();
    const portugueseVoice = voices.find((voice) => voice.lang.toLowerCase() === "pt-pt") ||
      voices.find((voice) => voice.lang.toLowerCase().startsWith("pt"));
    if (portugueseVoice) utterance.voice = portugueseVoice;
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => { setSpeaking(false); setNotice("Não foi possível reproduzir a resposta em voz alta."); };
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    setNotice("ALEX está a falar.");
  }

  return (
    <div className="voice-controls" aria-label="Controlos de voz do ALEX">
      <div className="voice-buttons">
        <button type="button" className={listening ? "voice-button active" : "voice-button"} onClick={toggleListening}>
          {listening ? "■ Parar de ouvir" : "🎙 Falar com o ALEX"}
        </button>
        <button type="button" className="voice-button secondary" onClick={speakLatest} disabled={!latestReply.trim()}>
          {speaking ? "■ Parar áudio" : "🔊 Ouvir última resposta"}
        </button>
      </div>
      {notice && <p className="voice-notice" role="status">{notice}</p>}
      {!recognitionAvailable && <p className="voice-hint">Se o reconhecimento não estiver disponível, usa o microfone do teclado do iPhone. A leitura das respostas continua disponível.</p>}
      <p className="voice-hint">O microfone só é ativado quando carregas no botão. O áudio é tratado pelo serviço de reconhecimento do navegador; não é guardado pelo ALEX.</p>
    </div>
  );
}
