/**
 * Orbita AI — Frontend
 * Чат с бесплатной нейросетью (Pollinations AI через сервер).
 * Стриминг SSE, markdown-рендер, звёзды.
 */
(function () {
  'use strict';

  const state = {
    messages: [],
    streaming: false,
  };

  const $ = (sel) => document.querySelector(sel);
  const messagesEl = $('#messages');
  const inputEl = $('#user-input');
  const sendBtn = $('#send-btn');
  const typingEl = $('#typing');
  const suggestionsEl = $('#suggestions');
  const clearBtn = $('#clear-chat');
  const navToggle = $('#nav-toggle');

  /* ── Helpers ── */
  function escHtml(s) {
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  /* ── Markdown renderer ── */
  function renderMd(text) {
    let html = escHtml(text);

    html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
      return `<pre><code class="lang-${lang}">${code.trim()}</code></pre>`;
    });
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    html = html.replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>');
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');
    html = html.replace(/^#### (.+)$/gm, '<h4>$1</h4>');
    html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
    html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
    html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');
    html = html.replace(/^---$/gm, '<hr>');

    html = html.replace(/^(\|.+\|)\n(\|[-| :]+\|)\n((?:\|.+\|\n?)*)/gm, (_, header, sep, body) => {
      const ths = header.split('|').filter(c => c.trim()).map(c => `<th>${c.trim()}</th>`).join('');
      const rows = body.trim().split('\n').map(row => {
        const tds = row.split('|').filter(c => c.trim()).map(c => `<td>${c.trim()}</td>`).join('');
        return `<tr>${tds}</tr>`;
      }).join('');
      return `<table><thead><tr>${ths}</tr></thead><tbody>${rows}</tbody></table>`;
    });

    html = html.replace(/^(\s*)[-*] (.+)$/gm, (_, indent, item) => `<li>${item}</li>`);
    html = html.replace(/((?:<li>.*<\/li>\n?)+)/g, '<ul>$1</ul>');
    html = html.replace(/^\d+\. (.+)$/gm, '<oli>$1</oli>');
    html = html.replace(/((?:<oli>.*<\/oli>\n?)+)/g, (m) => {
      return '<ol>' + m.replace(/<\/?oli>/g, (t) => t.replace('oli','li')) + '</ol>';
    });
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

    html = html.replace(/\n{2,}/g, '</p><p>');
    html = html.replace(/\n/g, '<br>');
    html = '<p>' + html + '</p>';
    html = html.replace(/<p>\s*<\/p>/g, '');
    html = html.replace(/<p>\s*(<table|<pre|<h[1-4]|<ul|<ol|<hr)/g, '$1');
    html = html.replace(/(<\/table>|<\/pre>|<\/h[1-4]>|<\/ul>|<\/ol>|<hr>)\s*<\/p>/g, '$1');

    return html;
  }

  /* ── Chat UI ── */
  function appendMessage(role, content) {
    const div = document.createElement('div');
    div.className = `msg msg-${role === 'user' ? 'user' : 'ai'}`;

    const avatar = document.createElement('div');
    avatar.className = 'msg-avatar';
    avatar.textContent = role === 'user' ? '👤' : '🪐';

    const body = document.createElement('div');
    body.className = 'msg-body';

    if (role === 'ai') {
      body.innerHTML = renderMd(content);
      const copyBtn = document.createElement('button');
      copyBtn.className = 'msg-copy';
      copyBtn.textContent = '📋 Копировать';
      copyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(content).then(() => {
          copyBtn.textContent = '✓ Скопировано';
          setTimeout(() => { copyBtn.textContent = '📋 Копировать'; }, 2000);
        });
      });
      body.appendChild(copyBtn);
    } else {
      body.innerHTML = `<p>${escHtml(content)}</p>`;
    }

    div.appendChild(avatar);
    div.appendChild(body);
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return body;
  }

  /* ── Streaming chat ── */
  async function sendMessage() {
    const text = inputEl.value.trim();
    if (!text || state.streaming) return;

    inputEl.value = '';
    inputEl.style.height = 'auto';
    state.messages.push({ role: 'user', content: text });
    appendMessage('user', text);
    suggestionsEl.style.display = 'none';
    typingEl.style.display = 'flex';
    sendBtn.disabled = true;
    state.streaming = true;

    const apiMessages = [
      { role: 'system', content: 'Ты Orbita AI — дружелюбный ИИ-ассистент. Отвечай на языке пользователя, кратко и по делу.' },
      ...state.messages.map(m => ({ role: m.role, content: m.content })),
    ];

    try {
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: apiMessages }),
      });

      if (!resp.ok) {
        const err = await resp.json();
        throw new Error(err.error || `HTTP ${resp.status}`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let fullContent = '';
      let buffer = '';
      const msgBody = appendMessage('assistant', '');

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data: ')) continue;
          const data = trimmed.slice(6);
          if (data === '[DONE]') break;

          try {
            const json = JSON.parse(data);
            const delta = json.choices?.[0]?.delta;
            if (delta && delta.content) {
              fullContent += delta.content;
              msgBody.innerHTML = renderMd(fullContent);
              messagesEl.scrollTop = messagesEl.scrollHeight;
            }
            // reasoning (внутренние рассуждения модели) игнорируем — не показываем пользователю
          } catch { /* ignore */ }
        }
      }

      if (fullContent) {
        state.messages.push({ role: 'assistant', content: fullContent });
        msgBody.innerHTML = renderMd(fullContent);
      } else {
        msgBody.innerHTML = '<p>Ответ пустой. Попробуйте ещё раз.</p>';
      }

    } catch (err) {
      appendMessage('ai', `⚠️ **Ошибка:** ${escHtml(err.message)}`);
    } finally {
      typingEl.style.display = 'none';
      sendBtn.disabled = false;
      state.streaming = false;
    }
  }

  /* ── Stars background ── */
  function initStars() {
    const canvas = $('#stars');
    const ctx = canvas.getContext('2d');
    let w, h, stars = [];

    function resize() {
      w = canvas.width = window.innerWidth;
      h = canvas.height = window.innerHeight;
    }

    function createStars(count) {
      stars = [];
      for (let i = 0; i < count; i++) {
        stars.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r: Math.random() * 1.5 + 0.3,
          a: Math.random(),
          speed: Math.random() * 0.005 + 0.002,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }

    function draw(t) {
      ctx.clearRect(0, 0, w, h);
      for (const s of stars) {
        const alpha = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,255,255,${alpha * s.a})`;
        ctx.fill();
      }
      requestAnimationFrame(draw);
    }

    resize();
    createStars(Math.floor(w * h / 5000));
    requestAnimationFrame(draw);
    window.addEventListener('resize', () => { resize(); createStars(Math.floor(w * h / 5000)); });
  }

  /* ── Auto-resize textarea ── */
  function autoResize() {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(inputEl.scrollHeight, 150) + 'px';
  }

  /* ── Init ── */
  function init() {
    sendBtn.addEventListener('click', sendMessage);
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });
    inputEl.addEventListener('input', autoResize);

    suggestionsEl.addEventListener('click', (e) => {
      const chip = e.target.closest('.suggestion-chip');
      if (chip) {
        inputEl.value = chip.dataset.text;
        sendMessage();
      }
    });

    clearBtn.addEventListener('click', () => {
      state.messages = [];
      messagesEl.innerHTML = `<div class="msg msg-ai" id="welcome-msg">
        <div class="msg-avatar">🪐</div>
        <div class="msg-body">
          <p>Чат очищен. Задайте новый вопрос!</p>
        </div>
      </div>`;
    });

    navToggle.addEventListener('click', () => {
      document.querySelector('.nav').classList.toggle('open');
    });

    document.querySelectorAll('.nav a').forEach(a => {
      a.addEventListener('click', () => {
        document.querySelector('.nav').classList.remove('open');
      });
    });

    initStars();
    inputEl.focus();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
