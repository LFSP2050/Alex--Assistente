"use client";

import { useEffect, useState } from "react";

type Bank = { name: string; country?: string; bic?: string; };
type Account = { id: string; name: string; currency: string; };
type Balance = { balance_amount?: { amount?: string; currency?: string }; balance_type?: string; reference_date?: string; };
type Transaction = { entry_reference?: string; transaction_id?: string; transaction_amount?: { amount?: string; currency?: string }; credit_debit_indicator?: string; booking_date?: string; value_date?: string; remittance_information?: string[]; };

export default function BankingManager() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [selectedBank, setSelectedBank] = useState("");
  const [selectedAccount, setSelectedAccount] = useState("");
  const [balances, setBalances] = useState<Balance[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [continuationKey, setContinuationKey] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadAccounts() {
    try {
      const response = await fetch("/api/banking/enable/accounts", { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setConnected(false);
        setAccounts([]);
        if (response.status !== 401) setError(data.error || "Não foi possível carregar as contas bancárias.");
        return;
      }
      setConnected(true);
      setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      setError("");
    } catch {
      setConnected(false);
      setAccounts([]);
      setError("Não foi possível contactar o ALEX para carregar as contas bancárias.");
    }
  }

  useEffect(() => { void loadAccounts(); }, []);

  async function loadBanks() {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/banking/enable/start?country=PT", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível obter a lista de bancos.");
      const list = Array.isArray(data) ? data : Array.isArray(data.aspsps) ? data.aspsps : [];
      const normalized = list.map((item: any) => ({
        name: typeof item?.name === "string" ? item.name : "",
        country: item?.country,
        bic: item?.bic,
      })).filter((item: Bank) => item.name);
      setBanks(normalized);
      if (!normalized.length) throw new Error("O fornecedor não devolveu bancos disponíveis para Portugal.");
    } catch (e) { setError(e instanceof Error ? e.message : "Erro ao obter bancos."); }
    finally { setBusy(false); }
  }

  async function connectBank() {
    if (!selectedBank) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/banking/enable/start", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aspsp_name: selectedBank }),
      });
      const data = await response.json();
      if (!response.ok || typeof data.url !== "string") throw new Error(data.error || "Não foi possível iniciar a autorização.");
      window.location.assign(data.url);
    } catch (e) { setError(e instanceof Error ? e.message : "Erro ao iniciar ligação."); setBusy(false); }
  }

  async function loadAccountData(accountId: string, nextKey?: string) {
    const loadingMore = Boolean(nextKey);
    setSelectedAccount(accountId);
    if (!loadingMore) { setBalances([]); setTransactions([]); setContinuationKey(null); }
    setBusy(true); setError("");
    try {
      const transactionUrl = "/api/banking/enable/accounts/" + encodeURIComponent(accountId) + "/transactions" + (nextKey ? "?continuation_key=" + encodeURIComponent(nextKey) : "");
      const [balanceResponse, transactionResponse] = await Promise.all([
        loadingMore ? Promise.resolve(null) : fetch("/api/banking/enable/accounts/" + encodeURIComponent(accountId) + "/balances", { cache: "no-store" }),
        fetch(transactionUrl, { cache: "no-store" }),
      ]);
      const balanceData = balanceResponse ? await balanceResponse.json() : null;
      const transactionData = await transactionResponse.json();
      if (balanceResponse && !balanceResponse.ok) throw new Error(balanceData.error || "Não foi possível consultar os saldos.");
      if (!transactionResponse.ok) throw new Error(transactionData.error || "Não foi possível consultar os movimentos.");
      if (balanceData) setBalances(Array.isArray(balanceData.balances) ? balanceData.balances : []);
      const nextTransactions = Array.isArray(transactionData.transactions) ? transactionData.transactions : [];
      setTransactions(current => loadingMore ? [...current, ...nextTransactions] : nextTransactions);
      setContinuationKey(typeof transactionData.continuationKey === "string" && transactionData.continuationKey ? transactionData.continuationKey : null);
    } catch (e) { setError(e instanceof Error ? e.message : "Erro ao consultar a conta."); }
    finally { setBusy(false); }
  }

  async function disconnect() {
    if (!window.confirm("Revogar a autorização bancária no fornecedor e remover a ligação deste navegador?")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/banking/enable/accounts/disconnect", { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível desligar.");
      setConnected(false); setAccounts([]); setSelectedAccount(""); setBalances([]); setTransactions([]); setContinuationKey(null);
      setMessage(data.message || "Ligação removida deste navegador.");
    } catch (e) { setError(e instanceof Error ? e.message : "Erro ao desligar."); }
    finally { setBusy(false); }
  }

  return <section className="calendar" id="financas">
    <div className="eyebrow">OPEN BANKING · ENABLE BANKING</div>
    <div className="calendar-heading"><h2>Finanças</h2><span className={connected ? "connected" : "pending"}>{connected ? "● Banco ligado" : "○ Sem ligação bancária"}</span></div>
    <p className="footnote">Consulta de saldos e movimentos em modo de leitura. O ALEX não inicia transferências nem pagamentos.</p>
    {!connected ? <>
      <button type="button" className="secondary" onClick={() => void loadBanks()} disabled={busy}>{busy ? "A carregar…" : "Ver bancos disponíveis"}</button>
      {banks.length > 0 && <div className="event-form">
        <label>Banco<select value={selectedBank} onChange={e => setSelectedBank(e.target.value)}>
          <option value="">Seleciona o banco</option>
          {banks.map(bank => <option key={bank.name} value={bank.name}>{bank.name}</option>)}
        </select></label>
        <button type="button" onClick={() => void connectBank()} disabled={busy || !selectedBank}>{busy ? "A preparar…" : "Ligar banco ↗"}</button>
      </div>}
      <p className="footnote">A ligação exige autorização no banco. Não introduzas credenciais bancárias no ALEX.</p>
    </> : <>
      <div className="calendar-toolbar"><p>{accounts.length} conta(s) autorizada(s)</p><button type="button" className="secondary" onClick={() => void loadAccounts()} disabled={busy}>Atualizar</button><button type="button" className="danger" onClick={() => void disconnect()} disabled={busy}>Revogar ligação bancária</button></div>
      <div className="event-form"><label>Conta<select value={selectedAccount} onChange={e => { if (e.target.value) void loadAccountData(e.target.value); else { setSelectedAccount(""); setBalances([]); setTransactions([]); setContinuationKey(null); } }}>
        <option value="">Seleciona uma conta</option>
        {accounts.map(account => <option key={account.id} value={account.id}>{account.name} {account.currency ? "· " + account.currency : ""}</option>)}
      </select></label></div>
      {balances.map((balance, index) => <article className="event" key={index}><div><h3>{balance.balance_type || "Saldo"}</h3><p>{balance.reference_date || ""}</p></div><strong>{balance.balance_amount?.amount || "—"} {balance.balance_amount?.currency || ""}</strong></article>)}
      {transactions.length > 0 && <><h3>Movimentos recentes</h3><div className="event-list">{transactions.map((transaction, index) => <article className="event" key={transaction.entry_reference || transaction.transaction_id || index}><div><h3>{transaction.remittance_information?.join(" ") || "Movimento bancário"}</h3><p>{transaction.booking_date || transaction.value_date || "Data não indicada"}</p></div><strong>{transaction.credit_debit_indicator === "DBIT" ? "−" : "+"}{transaction.transaction_amount?.amount || "—"} {transaction.transaction_amount?.currency || ""}</strong></article>)}</div></>}
      {continuationKey && <button type="button" className="secondary" onClick={() => void loadAccountData(selectedAccount, continuationKey)} disabled={busy}>Carregar mais movimentos</button>}
      {selectedAccount && balances.length === 0 && transactions.length === 0 && !busy && <p className="empty">Não foram devolvidos saldos ou movimentos para esta conta.</p>}
    </>}
    {busy && <p className="pending">A consultar…</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p className="connected" role="status">{message}</p>}
  </section>;
}
