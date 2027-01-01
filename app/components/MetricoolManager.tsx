"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { isAllowedMetricoolMediaUrl, isMetricoolMediaCompatible } from "@/lib/metricool";

type BrandStatus = {
  connected: boolean;
  configured: boolean;
  missing?: string[];
  error?: string;
  brand?: { id: string; name: string; timezone: string; networks: string[] };
};
type ScheduledPost = Record<string, unknown>;
const networkOptions = [
  ["Facebook", "facebook"], ["Instagram", "instagram"], ["TikTok", "tiktok"], ["YouTube", "youtube"],
  ["LinkedIn", "linkedin"], ["X", "twitter"], ["Threads", "threads"], ["Bluesky", "bluesky"],
] as const;
const slugByName: Record<string, string> = {
  Facebook: "facebook", Instagram: "instagram", TikTok: "tiktok", YouTube: "youtube", LinkedIn: "linkedin",
  X: "twitter", Threads: "threads", Bluesky: "bluesky",
};

function localDateTimeTomorrow() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(12, 0, 0, 0);
  const pad = (value: number) => String(value).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) +
    "T" + pad(date.getHours()) + ":" + pad(date.getMinutes());
}
function getPostList(value: unknown): ScheduledPost[] {
  if (Array.isArray(value)) return value.filter(item => item && typeof item === "object") as ScheduledPost[];
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.data)) return record.data.filter(item => item && typeof item === "object") as ScheduledPost[];
    if (Array.isArray(record.posts)) return record.posts.filter(item => item && typeof item === "object") as ScheduledPost[];
  }
  return [];
}
function postText(post: ScheduledPost) {
  return typeof post.text === "string" ? post.text : typeof post.caption === "string" ? post.caption : "Publicação agendada";
}
function postDate(post: ScheduledPost) {
  const publication = post.publicationDate && typeof post.publicationDate === "object"
    ? (post.publicationDate as Record<string, unknown>).dateTime : undefined;
  const raw = typeof publication === "string" ? publication : typeof post.date === "string" ? post.date : "";
  if (!raw) return "Data não indicada";
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? raw : parsed.toLocaleString("pt-PT", { dateStyle: "medium", timeStyle: "short" });
}

export default function MetricoolManager({ onConnectionChange }: { onConnectionChange?: (connected: boolean) => void }) {
  const [status, setStatus] = useState<BrandStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [posts, setPosts] = useState<ScheduledPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [caption, setCaption] = useState("");
  const [dateTime, setDateTime] = useState(localDateTimeTomorrow());
  const [mediaText, setMediaText] = useState("");
  const [youtubeTitle, setYoutubeTitle] = useState("");
  const [youtubeType, setYoutubeType] = useState<"video" | "short">("video");
  const [youtubeMadeForKids, setYoutubeMadeForKids] = useState<"" | "yes" | "no">("");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const available = useMemo(() => (status?.brand?.networks ?? [])
    .map(name => slugByName[name]).filter((value): value is string => Boolean(value)), [status]);

  async function loadStatus() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/metricool/status", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível consultar a ligação Metricool.");
      setStatus(data);
      onConnectionChange?.(Boolean(data.connected));
      if (data.connected && Array.isArray(data.brand?.networks)) {
        const first = data.brand.networks.map((name: string) => slugByName[name]).find((name: string) => name && networkOptions.some(item => item[1] === name));
        if (first) setSelected(current => current.length ? current : [first]);
      }
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Erro ao consultar Metricool.";
      // Keep the reconnect path visible when an existing token can no longer be refreshed.
      // A failed status request must not leave the user without a way to re-authorize.
      setStatus({ connected: false, configured: true, error: message });
      onConnectionChange?.(false);
      setError("");
    } finally {
      setLoading(false);
    }
  }

  async function loadPosts() {
    setPostsLoading(true);
    try {
      const from = new Date();
      const to = new Date();
      to.setDate(to.getDate() + 30);
      const query = new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), brandId: status?.brand?.id || "8979655" });
      const response = await fetch("/api/metricool/posts?" + query.toString(), { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível carregar o planeador.");
      setPosts(getPostList(data.posts));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Erro ao carregar o planeador.");
    } finally {
      setPostsLoading(false);
    }
  }

  useEffect(() => { void loadStatus(); }, []);
  useEffect(() => { if (status?.connected) void loadPosts(); }, [status?.connected]);

  function toggleNetwork(network: string) {
    setSelected(current => current.includes(network) ? current.filter(item => item !== network) : [...current, network]);
  }

  async function disconnectMetricool() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/metricool/disconnect", { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível desligar o Metricool.");
      setStatus({ connected: false, configured: false });
      onConnectionChange?.(false);
      setPosts([]);
      setMessage("Ligação Metricool desligada.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Erro ao desligar Metricool.");
    } finally {
      setBusy(false);
    }
  }

  async function schedulePost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    const media = mediaText.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
    if (selected.length === 0) {
      setError("Seleciona pelo menos uma rede de destino.");
      return;
    }
    if (media.length > 10) {
      setError("Podes indicar no máximo 10 ficheiros multimédia por publicação.");
      return;
    }
    if (media.some(url => !isAllowedMetricoolMediaUrl(url))) {
      setError("Cada ficheiro tem de usar um URL HTTPS público, sem credenciais nem portas personalizadas.");
      return;
    }
    if (media.some(url => !isMetricoolMediaCompatible(url, selected))) {
      setError("O formato de um ou mais ficheiros não é compatível com todas as redes selecionadas. Verifica as extensões permitidas por cada rede.");
      return;
    }
    if (selected.some(network => ["instagram", "tiktok", "youtube"].includes(network)) && media.length === 0) {
      setError("As redes Instagram, TikTok e YouTube exigem pelo menos um ficheiro multimédia.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const payload = { text: caption.trim(), dateTime, providers: selected, media, brandId: status?.brand?.id || "8979655", ...(selected.includes("youtube") ? { youtubeTitle: youtubeTitle.trim(), youtubeType, ...(youtubeMadeForKids !== "" ? { youtubeMadeForKids: youtubeMadeForKids === "yes" } : {}) } : {}) };
      const prepared = await fetch("/api/actions/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "metricool.post.create", payload }),
      });
      const confirmation = await prepared.json();
      if (!prepared.ok) throw new Error(confirmation.error || "Não foi possível preparar a confirmação.");
      if (!window.confirm(String(confirmation.summary || "Confirmas o agendamento desta publicação?"))) return;
      const response = await fetch("/api/metricool/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, confirmationToken: confirmation.confirmationToken }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível agendar a publicação.");
      setCaption("");
      setMediaText("");
      setMessage("Publicação agendada no Metricool.");
      await loadPosts();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Erro ao agendar a publicação.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="calendar metricool-panel" id="redes-sociais">
      <div className="eyebrow">GESTÃO DE REDES SOCIAIS</div>
      <div className="calendar-heading">
        <h2>Metricool</h2>
        <span className={status?.connected ? "connected" : "pending"}>
          {loading ? "A verificar…" : status?.connected ? "● Ligado" : "○ Por configurar"}
        </span>
      </div>
      <p className="footnote">Planeia e agenda publicações nas redes ligadas à tua marca Metricool. Cada publicação exige confirmação antes de ser enviada para o planeador.</p>

      {loading ? <p className="pending">A verificar a ligação segura…</p> : null}
      {!loading && status?.connected && status.brand ? (
        <>
          <div className="metricool-brand">
            <div><strong>{status.brand.name}</strong><small>Marca {status.brand.id} · Fuso horário {status.brand.timezone}</small></div>
            <div className="metricool-networks">{status.brand.networks.map(network => <span key={network}>{network}</span>)}</div>
            <div className="event-actions"><button type="button" className="secondary" onClick={() => void loadStatus()}>Atualizar</button><button type="button" className="secondary" disabled={busy} onClick={() => void disconnectMetricool()}>Desligar</button></div>
          </div>
          <form className="metricool-form" onSubmit={schedulePost}>
            <label>Texto da publicação<textarea value={caption} onChange={event => setCaption(event.target.value)} maxLength={5000} rows={4} placeholder="Escreve a publicação…" required /></label>
            <label>Data e hora de Portugal<input type="datetime-local" value={dateTime} onChange={event => setDateTime(event.target.value)} required /></label>
            <div className="metricool-network-picker">
              <strong>Redes de destino</strong>
              <div>{networkOptions.filter(([, network]) => available.includes(network)).map(([label, network]) => (
                <label key={network}><input type="checkbox" checked={selected.includes(network)} onChange={() => toggleNetwork(network)} /> {label}</label>
              ))}</div>
              {available.length === 0 ? <small>Não foram detetadas redes compatíveis para agendamento.</small> : null}
            </div>
            {selected.includes("youtube") ? (
              <div className="metricool-youtube-fields">
                <label>Título do vídeo YouTube<input value={youtubeTitle} onChange={event => setYoutubeTitle(event.target.value)} maxLength={100} required placeholder="Título do vídeo" /></label>
                <label>Formato YouTube<select value={youtubeType} onChange={event => setYoutubeType(event.target.value as "video" | "short")}><option value="video">Vídeo</option><option value="short">Short</option></select></label>
                <label>Público infantil<select value={youtubeMadeForKids} onChange={event => setYoutubeMadeForKids(event.target.value as "" | "yes" | "no")} required><option value="">Seleciona uma opção</option><option value="yes">Sim, é destinado a crianças</option><option value="no">Não é destinado a crianças</option></select></label>
                <small>O YouTube exige um vídeo. Usa um URL HTTPS público de um ficheiro de vídeo na secção multimédia.</small>
              </div>
            ) : null}
            <label>Multimédia — URLs HTTPS, um por linha (obrigatório para Instagram, TikTok e YouTube)<textarea value={mediaText} onChange={event => setMediaText(event.target.value)} rows={2} placeholder="https://…" /></label>
            <button disabled={busy || !caption.trim() || !dateTime || selected.length === 0 || available.length === 0 || (selected.includes("youtube") && (!youtubeTitle.trim() || !youtubeMadeForKids))}>{busy ? "A agendar…" : "Preparar e agendar publicação"}</button>
          </form>
          <div className="calendar-toolbar"><p>Publicações agendadas — próximos 30 dias</p><button type="button" className="secondary" onClick={() => void loadPosts()}>Atualizar planeador</button></div>
          {postsLoading ? <p className="pending">A carregar publicações…</p> : posts.length ? (
            <div className="event-list">{posts.map((post, index) => (
              <article className="event" key={String(post.id ?? post.uuid ?? index)}>
                <div><h3>{postText(post)}</h3><p>{postDate(post)}</p></div>
                <span className="metricool-post-networks">{Array.isArray(post.providers) ? post.providers.map(provider => typeof provider === "object" && provider ? String((provider as Record<string, unknown>).network ?? "") : String(provider)).filter(Boolean).join(" · ") : "Metricool"}</span>
              </article>
            ))}</div>
          ) : <p className="empty calendar-empty">Não existem publicações agendadas neste intervalo.</p>}
        </>
      ) : null}
      {!loading && status && !status.connected ? (
        <div className="metricool-setup">
          <strong>Liga a tua conta Metricool ao website ALEX.</strong>
          <p>Ligação OAuth oficial. A autorização concede ao ALEX acesso amplo à tua conta Metricool: marcas, métricas, publicações, Inbox, comentários, Smartlinks, avaliações Google, anúncios, autolistas e ficheiros Canva/Drive ligados, conforme as permissões do serviço. Autoriza apenas se confiares nesta aplicação.</p>
          <p>Este painel ALEX utiliza atualmente apenas a consulta de marcas/redes, leitura de publicações agendadas e criação de novos agendamentos com confirmação. As restantes áreas ainda não estão integradas no painel.</p>
          <p>Ao autorizar, o ALEX poderá consultar as marcas e redes ligadas, listar publicações agendadas e criar novos agendamentos com confirmação. As métricas, edição e eliminação de publicações ainda não estão disponíveis neste painel.</p>
          <a className="connect" href="/api/auth/metricool">Ligar Metricool com segurança ↗</a>
        </div>
      ) : null}
      {!loading && status?.configured && !status.connected && status.error ? <p className="error">{status.error}</p> : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
      {message ? <p className="connected" role="status">{message}</p> : null}
      <p className="footnote">O MCP oficial disponibiliza ferramentas adicionais, mas este painel ALEX ainda não integra Inbox, comentários, avaliações Google, Smartlinks, campanhas de anúncios, autolistas ou ficheiros Canva/Drive. Os limites do teu plano Metricool continuam em vigor.</p>
    </section>
  );
}
