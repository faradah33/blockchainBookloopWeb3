import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import RoleCat from './BookloopMascot.jsx';
import { BookCover } from './SellerDashboard.jsx';
import { appPath } from './appPaths.js';
import {
  createMaoConversation,
  deleteMaoConversation,
  getMaoConversation,
  getMaoConversations,
  getMaoStatus,
  getPublicCatalog,
  sendMaoMessage,
} from './services/phantomAuth.js';
import './MaoChat.css';

const markdownComponents = {
  a: ({ children, ...props }) => (
    <a {...props} target="_blank" rel="noopener noreferrer">{children}</a>
  ),
  table: ({ children }) => (
    <div className="mao-chat-table-wrap">
      <table>{children}</table>
    </div>
  ),
};

const bookIntentPattern = /\b(rekomendasi|rekomendasikan|sarankan|contoh|bandingkan|perbandingan|beda|genre|judul|beberapa buku|pilihan buku|buku apa)\b/i;

function normalizeText(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/[\u2010-\u2015\u2212\uFE63\uFF0D]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('id-ID');
}

function formatCurrency(value) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(value));
}

function formatAssistantMarkdown(content) {
  const lines = String(content || '').split('\n');
  const formattedLines = [];
  let insideCodeBlock = false;

  for (let index = 0; index < lines.length;) {
    const line = lines[index];
    if (/^\s*```/.test(line)) {
      insideCodeBlock = !insideCodeBlock;
      formattedLines.push(line);
      index += 1;
      continue;
    }
    if (insideCodeBlock || !line.includes('\t')) {
      formattedLines.push(line);
      index += 1;
      continue;
    }

    const rows = [];
    while (index < lines.length && lines[index].includes('\t')) {
      rows.push(lines[index].split('\t').map((cell) => cell.trim().replace(/\|/g, '\\|')));
      index += 1;
    }
    if (rows.length < 2) {
      formattedLines.push(rows[0].join('\t'));
      continue;
    }
    const columnCount = Math.max(...rows.map((row) => row.length));
    const markdownRow = (row) => (
      `| ${Array.from({ length: columnCount }, (_, column) => row[column] || '').join(' | ')} |`
    );
    formattedLines.push(markdownRow(rows[0]));
    formattedLines.push(`| ${Array(columnCount).fill('---').join(' | ')} |`);
    formattedLines.push(...rows.slice(1).map(markdownRow));
  }

  return formattedLines.join('\n');
}

function BookRecommendations({ books, shops }) {
  const shopNames = new Map((shops || []).map((shop) => [shop.id, shop.name]));

  return (
    <div className="mao-chat-book-grid" aria-label="Buku dari katalog BookLoop">
      {books.map((book) => (
        <article className="mao-chat-book-card" key={book.id}>
          <BookCover book={book} className="mao-chat-book-cover" />
          <div className="mao-chat-book-details">
            <h4>{book.title}</h4>
            {book.author && <p className="mao-chat-book-author">{book.author}</p>}
            {book.category && <span className="mao-chat-book-genre">{book.category}</span>}
            {book.price !== null && book.price !== undefined && book.price !== ''
              && <p className="mao-chat-book-price">{formatCurrency(book.price)}</p>}
            {book.condition && <p className="mao-chat-book-meta">Kondisi: {book.condition}</p>}
            {(book.business || shopNames.get(book.shopId))
              && <p className="mao-chat-book-meta">Toko: {book.business || shopNames.get(book.shopId)}</p>}
            <a
              className="mao-chat-book-link"
              href={appPath(`/book/${encodeURIComponent(book.digitalId || book.id)}`, import.meta.env.BASE_URL)}
            >
              Lihat detail
            </a>
          </div>
        </article>
      ))}
    </div>
  );
}

export default function MaoChat() {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState('');
  const [messages, setMessages] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState('');
  const [conversationsLoaded, setConversationsLoaded] = useState(false);
  const [conversationsLoading, setConversationsLoading] = useState(false);
  const [conversationBusy, setConversationBusy] = useState(false);
  const [conversationError, setConversationError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const messagesContainerRef = useRef(null);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const messageIdRef = useRef(0);
  const shouldAutoScrollRef = useRef(true);

  useEffect(() => {
    if (!open || status) return undefined;
    let cancelled = false;
    getMaoStatus()
      .then((result) => {
        if (!result || typeof result.configured !== 'boolean') {
          throw new Error('Backend mengembalikan status Mao yang tidak valid.');
        }
        if (!cancelled) {
          setStatus(result);
          setStatusError('');
        }
      })
      .catch((error) => {
        if (!cancelled) setStatusError(error.message || 'Status Mao tidak dapat dimuat.');
      });
    return () => { cancelled = true; };
  }, [open, status]);

  useEffect(() => {
    if (!open || conversationsLoaded) return undefined;
    let cancelled = false;
    setConversationsLoading(true);
    getMaoConversations()
      .then(async (result) => {
        if (!Array.isArray(result?.conversations)) {
          throw new Error('Backend mengembalikan riwayat Mao yang tidak valid.');
        }
        if (cancelled) return;
        setConversations(result.conversations);
        const firstConversation = result.conversations[0];
        if (firstConversation) {
          const detail = await getMaoConversation(firstConversation.id);
          if (!cancelled) {
            setActiveConversationId(detail.conversation.id);
            setMessages(detail.conversation.messages);
            messageIdRef.current = detail.conversation.messages.reduce(
              (max, message) => Math.max(max, Number(message.id) || 0),
              0,
            );
          }
        }
        if (!cancelled) {
          setConversationError('');
          setConversationsLoaded(true);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setConversationError(error.message || 'Riwayat Mao tidak dapat dimuat.');
        }
      })
      .finally(() => {
        if (!cancelled) setConversationsLoading(false);
      });
    return () => { cancelled = true; };
  }, [open, conversationsLoaded]);

  useEffect(() => {
    if (shouldAutoScrollRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, sending]);

  async function refreshConversations() {
    const result = await getMaoConversations();
    if (!Array.isArray(result?.conversations)) {
      throw new Error('Backend mengembalikan riwayat Mao yang tidak valid.');
    }
    setConversations(result.conversations);
    return result.conversations;
  }

  async function openConversation(conversationId) {
    if (!conversationId) return;
    setConversationBusy(true);
    setConversationError('');
    try {
      const result = await getMaoConversation(conversationId);
      if (!result?.conversation || !Array.isArray(result.conversation.messages)) {
        throw new Error('Backend mengembalikan percakapan Mao yang tidak valid.');
      }
      setActiveConversationId(result.conversation.id);
      setMessages(result.conversation.messages);
      messageIdRef.current = result.conversation.messages.reduce(
        (max, message) => Math.max(max, Number(message.id) || 0),
        0,
      );
    } catch (error) {
      setConversationError(error.message || 'Percakapan Mao tidak dapat dimuat.');
    } finally {
      setConversationBusy(false);
    }
  }

  async function startConversation() {
    if (sending) return;
    setConversationBusy(true);
    setConversationError('');
    try {
      const result = await createMaoConversation();
      if (!result?.conversation?.id) {
        throw new Error('Backend tidak mengembalikan percakapan baru.');
      }
      setActiveConversationId(result.conversation.id);
      setMessages([]);
      messageIdRef.current = 0;
      setConversationsLoaded(true);
      setConversations((current) => [result.conversation, ...current]);
    } catch (error) {
      setConversationError(error.message || 'Percakapan Mao baru tidak dapat dibuat.');
    } finally {
      setConversationBusy(false);
    }
  }

  async function removeConversation() {
    if (!activeConversationId || conversationBusy || sending) return;
    if (!window.confirm('Hapus percakapan Mao ini secara permanen?')) return;
    setConversationBusy(true);
    setConversationError('');
    try {
      await deleteMaoConversation(activeConversationId);
      const remaining = await refreshConversations();
      if (remaining.length) {
        await openConversation(remaining[0].id);
      } else {
        setActiveConversationId('');
        setMessages([]);
      }
    } catch (error) {
      setConversationError(error.message || 'Percakapan Mao tidak dapat dihapus.');
    } finally {
      setConversationBusy(false);
    }
  }

  function updateBookCards(messageId, sourceTitles, catalog) {
    if (!Array.isArray(catalog?.books)) {
      throw new Error('Katalog BookLoop mengembalikan data yang tidak valid.');
    }
    const availableBooks = sourceTitles
      .map((title) => catalog.books.find((book) => normalizeText(book.title) === title))
      .filter((book, index, books) => book && books.findIndex((candidate) => candidate.id === book.id) === index);
    setMessages((current) => current.map((item) => (
      item.id === messageId
        ? {
          ...item,
          recommendedBooks: availableBooks,
          shops: catalog.shops,
          bookLoadError: availableBooks.length
            ? ''
            : 'Buku yang dirujuk Mao tidak ditemukan di katalog publik saat ini.',
        }
        : item
    )));
  }

  async function submitMessage(event) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || sending || conversationsLoading || conversationBusy || !status?.configured) return;
    shouldAutoScrollRef.current = true;
    messageIdRef.current += 1;
    const userMessage = { id: messageIdRef.current, role: 'user', content: message };
    setMessages((current) => [...current, userMessage]);
    setDraft('');
    if (inputRef.current) inputRef.current.style.height = '';
    setSending(true);
    try {
      let conversationId = activeConversationId;
      if (!conversationId) {
        const created = await createMaoConversation();
        conversationId = created?.conversation?.id;
        if (!conversationId) throw new Error('Backend tidak mengembalikan percakapan baru.');
        setActiveConversationId(conversationId);
        setConversations((current) => [created.conversation, ...current]);
      }
      const result = await sendMaoMessage(conversationId, message);
      if (typeof result?.answer !== 'string' || !Array.isArray(result.sources)) {
        throw new Error('Backend mengembalikan jawaban Mao yang tidak valid.');
      }
      messageIdRef.current += 1;
      const assistantId = messageIdRef.current;
      const bookSources = result.sources.filter((source) => (
        typeof source === 'string' && /^Buku:\s*/i.test(source)
      ));
      setMessages((current) => [...current, {
        id: assistantId,
        role: 'assistant',
        content: result.answer,
        sources: result.sources,
      }]);
      try {
        setConversations(await refreshConversations());
        setConversationError('');
      } catch (error) {
        setConversationError(error.message || 'Riwayat Mao tidak dapat diperbarui.');
      }

      if (bookIntentPattern.test(message) && bookSources.length) {
        const answerAndQuestion = normalizeText(`${message}\n${result.answer}`);
        const sourceTitles = bookSources.map((source) => (
          normalizeText(source.replace(/^Buku:\s*/i, ''))
        )).filter((title) => answerAndQuestion.includes(title));
        if (sourceTitles.length) {
          getPublicCatalog()
            .then((catalog) => updateBookCards(assistantId, sourceTitles, catalog))
            .catch(() => {
              setMessages((current) => current.map((item) => (
                item.id === assistantId
                  ? { ...item, bookLoadError: 'Kartu buku belum dapat dimuat dari katalog BookLoop.' }
                  : item
              )));
            });
        }
      }
    } catch (error) {
      messageIdRef.current += 1;
      setMessages((current) => [...current, {
        id: messageIdRef.current,
        role: 'error',
        content: error.message || 'Mao tidak dapat menjawab saat ini. Coba lagi nanti.',
      }]);
    } finally {
      setSending(false);
    }
  }

  function handleDraftChange(event) {
    const input = event.currentTarget;
    setDraft(input.value);
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 96)}px`;
  }

  function handleInputKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  return (
    <aside className="mao-chat-widget">
      {open && (
        <section className="mao-chat-panel" role="dialog" aria-labelledby="mao-chat-title">
          <header className="mao-chat-header">
            <span className="mao-chat-avatar" aria-hidden="true">
              <RoleCat type="buyer" className="mao-chat-cat" />
            </span>
            <span className="mao-chat-heading">
              <strong id="mao-chat-title">Mao</strong>
              <small>Asisten informasi BookLoop</small>
            </span>
            <button type="button" aria-label="Tutup chat Mao" onClick={() => setOpen(false)}>×</button>
          </header>
          {(status?.configured || conversations.length > 0) && (
            <div className="mao-chat-conversation-bar">
              <label className="mao-chat-sr-only" htmlFor="mao-conversation-select">Pilih riwayat percakapan</label>
              <select
                id="mao-conversation-select"
                value={activeConversationId}
                onChange={(event) => openConversation(event.target.value)}
                disabled={conversationBusy || conversationsLoading || sending}
              >
                {!activeConversationId && <option value="">Percakapan baru</option>}
                {conversations.map((conversation) => (
                  <option value={conversation.id} key={conversation.id}>
                    {conversation.title || 'Percakapan baru'}
                  </option>
                ))}
              </select>
              <button type="button" onClick={startConversation} disabled={conversationBusy || sending}>
                Baru
              </button>
              <button
                type="button"
                onClick={removeConversation}
                disabled={!activeConversationId || conversationBusy || sending}
              >
                Hapus
              </button>
            </div>
          )}
          <div
            className="mao-chat-messages"
            role="log"
            aria-live="polite"
            ref={messagesContainerRef}
            onScroll={(event) => {
              const container = event.currentTarget;
              shouldAutoScrollRef.current = (
                container.scrollHeight - container.scrollTop - container.clientHeight < 48
              );
            }}
          >
            {statusError && <p className="mao-chat-system-message is-error" role="alert">{statusError}</p>}
            {conversationError && <p className="mao-chat-system-message is-error" role="alert">{conversationError}</p>}
            {conversationsLoading && <p className="mao-chat-system-message" role="status">Memuat riwayat percakapan…</p>}
            {!status && !statusError && <p className="mao-chat-system-message" role="status">Memeriksa konfigurasi Mao…</p>}
            {status && !status.configured && (
              <p className="mao-chat-system-message">{status.message}</p>
            )}
            {status?.configured && messages.length === 0 && (
              <p className="mao-chat-system-message">
                Halo, gue Mao. Mau ngobrol soal buku, cari bacaan, atau cek info katalog BookLoop?
              </p>
            )}
            {messages.map((message) => (
              <article
                className={`mao-chat-message is-${message.role}`}
                key={message.id}
              >
                {message.role === 'assistant' ? (
                  <div className="mao-chat-markdown">
                    <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                      {formatAssistantMarkdown(message.content)}
                    </ReactMarkdown>
                  </div>
                ) : <p>{message.content}</p>}
                {message.recommendedBooks?.length > 0 && (
                  <BookRecommendations books={message.recommendedBooks} shops={message.shops} />
                )}
                {message.bookLoadError && (
                  <p className="mao-chat-book-error" role="status">{message.bookLoadError}</p>
                )}
                {message.sources?.length > 0 && (
                  <small>Sumber: {message.sources.join(' · ')}</small>
                )}
              </article>
            ))}
            {sending && (
              <p className="mao-chat-system-message mao-chat-typing" role="status" aria-label="Mao sedang mengetik">
                <span />
                <span />
                <span />
              </p>
            )}
            <span ref={messagesEndRef} />
          </div>
          {status?.configured && (
            <form className="mao-chat-form" onSubmit={submitMessage}>
              <label className="mao-chat-sr-only" htmlFor="mao-chat-input">Tulis pertanyaan untuk Mao</label>
              <textarea
                id="mao-chat-input"
                ref={inputRef}
                value={draft}
                onChange={handleDraftChange}
                onKeyDown={handleInputKeyDown}
                maxLength={600}
                rows={1}
                placeholder="Tanyakan tentang buku atau toko…"
                disabled={sending || conversationsLoading || conversationBusy}
              />
              <button
                type="submit"
                disabled={sending || conversationsLoading || conversationBusy || !draft.trim()}
                aria-label="Kirim pertanyaan"
              >
                <svg className="mao-chat-send-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M21 3 10.8 13.2M21 3l-6.5 18-3.7-7.3L3 10l18-7Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>Kirim</span>
              </button>
            </form>
          )}
        </section>
      )}
      <button
        className="mao-chat-launcher"
        type="button"
        aria-label={open ? 'Tutup chat Mao' : 'Buka chat Mao'}
        title={open ? 'Tutup chat Mao' : 'Chat dengan Mao'}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {open ? (
          <>
            <span className="mao-chat-launcher-close" aria-hidden="true">×</span>
            <span className="mao-chat-launcher-label">Tutup Mao</span>
          </>
        ) : (
          <>
            <span className="mao-chat-launcher-icon">
              <RoleCat type="buyer" className="mao-chat-launcher-cat" />
            </span>
            <span className="mao-chat-launcher-label">Chat dengan Mao</span>
          </>
        )}
      </button>
    </aside>
  );
}
