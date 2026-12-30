import React, { useState } from 'react';
import { CheckIcon, CopyIcon } from '../icons.jsx';
import { emojiForShortcode } from './emoji.js';
import { mediaUrl } from '../api.js';
import RoleIcon from '../RoleIcon.jsx';
import { roleTextStyle } from './roleStyle.js';

// Formatting tokens may not span angle brackets, so literal HTML-ish text is
// preserved verbatim (and never re-interpreted).
const INLINE_SOURCE =
  '`[^`\\n]+`|\\|\\|[\\s\\S]+?\\|\\||\\*\\*[^*<>\\n]+\\*\\*|__[^_<>\\n]+__|~~[^~<>\\n]+~~|\\*[^*<>\\n]+\\*|(?<![A-Za-z0-9])_[^_<>\\n]+_(?![A-Za-z0-9])|\\[[^\\]\\n<>]+\\]\\(https?:\\/\\/[^\\s<>()]+\\)|https?:\\/\\/[^\\s<]+|<@!?\\d+>|<#\\d+>|<@&\\d+>|<t:\\d+(?::[tTdDfFR])?>|:[A-Za-z0-9_+\\-]{2,}:';

const TS_STYLES = {
  t: { hour: 'numeric', minute: '2-digit' },
  T: { hour: 'numeric', minute: '2-digit', second: '2-digit' },
  d: { year: 'numeric', month: '2-digit', day: '2-digit' },
  D: { year: 'numeric', month: 'long', day: 'numeric' },
  f: { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' },
  F: { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long', hour: 'numeric', minute: '2-digit' },
};

function formatTimestamp(token) {
  const m = /^<t:(\d+)(?::([tTdDfFR]))?>$/.exec(token);
  if (!m) return token;
  const ms = Number(m[1]) * 1000;
  const style = m[2] || 'f';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return token;
  if (style === 'R') {
    const diff = ms - Date.now();
    const abs = Math.abs(diff);
    const units = [
      ['year', 31536000000],
      ['month', 2592000000],
      ['day', 86400000],
      ['hour', 3600000],
      ['minute', 60000],
      ['second', 1000],
    ];
    let text = 'now';
    for (const [unit, size] of units) {
      if (abs >= size) {
        const value = Math.round(abs / size);
        text = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(diff < 0 ? -value : value, unit);
        break;
      }
    }
    return <span className="md-time">{text}</span>;
  }
  const opts = TS_STYLES[style] || TS_STYLES.f;
  return (
    <span className="md-time" title={date.toLocaleString()}>
      {new Intl.DateTimeFormat(undefined, opts).format(date)}
    </span>
  );
}

function Spoiler({ children }) {
  const [open, setOpen] = useState(false);
  return (
    <span
      className={`md-spoiler ${open ? 'open' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => setOpen(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') setOpen(true);
      }}
    >
      {children}
    </span>
  );
}

function renderInline(text, ctx, depth = 0) {
  if (text == null) return null;
  const str = String(text);
  const out = [];
  let last = 0;
  let key = 0;
  const re = new RegExp(INLINE_SOURCE, 'g');
  let m;
  while ((m = re.exec(str))) {
    if (m.index > last) out.push(str.slice(last, m.index));
    const token = m[0];
    const inner = token.slice(2, -2);
    const k = `i${key++}`;
    if (token[0] === '`') {
      out.push(
        <code className="md-code" key={k}>
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('||')) {
      out.push(<Spoiler key={k}>{depth < 3 ? renderInline(inner, ctx, depth + 1) : inner}</Spoiler>);
    } else if (token.startsWith('**')) {
      out.push(<strong key={k}>{depth < 3 ? renderInline(inner, ctx, depth + 1) : inner}</strong>);
    } else if (token.startsWith('__')) {
      out.push(<u key={k}>{depth < 3 ? renderInline(inner, ctx, depth + 1) : inner}</u>);
    } else if (token.startsWith('~~')) {
      out.push(<del key={k}>{depth < 3 ? renderInline(inner, ctx, depth + 1) : inner}</del>);
    } else if (token[0] === '*' || token[0] === '_') {
      out.push(<em key={k}>{depth < 3 ? renderInline(token.slice(1, -1), ctx, depth + 1) : token.slice(1, -1)}</em>);
    } else if (token[0] === '[' && token.includes('](')) {
      const mm = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      if (mm) {
        out.push(
          <a key={k} href={mm[2]} target="_blank" rel="noreferrer noopener" className="msg-link">
            {renderInline(mm[1], ctx, depth + 1)}
          </a>
        );
      } else {
        out.push(token);
      }
    } else if (token.startsWith('http')) {
      let href = token;
      let tail = '';
      while (/[.,!?;:]$/.test(href)) {
        tail = href.slice(-1) + tail;
        href = href.slice(0, -1);
      }
      out.push(
        <a key={k} href={href} target="_blank" rel="noreferrer noopener" className="msg-link">
          {href}
        </a>
      );
      if (tail) out.push(tail);
    } else if (token.startsWith('<@&')) {
      const id = token.slice(3, -1);
      const role = ctx.rolesById && ctx.rolesById[id];
      out.push(
        <span key={k} className="mention role">
          {role && role.icon ? <RoleIcon role={role} size={14} /> : null}
          <span className={role ? roleTextStyle(role).className : ''} style={role ? roleTextStyle(role).style : undefined}>
            @{role ? role.name : 'role'}
          </span>
        </span>
      );
    } else if (token.startsWith('<#')) {
      const id = token.slice(2, -1);
      const channel = ctx.channelsById && ctx.channelsById[id];
      out.push(
        <span key={k} className="mention channel">
          #{channel ? channel.name : 'unknown'}
        </span>
      );
    } else if (token.startsWith('<@')) {
      const id = token.replace(/^<@!?/, '').replace('>', '');
      const user = ctx.usersById && ctx.usersById[id];
      out.push(
        <span key={k} className="mention user">
          @{user ? user.displayName || user.username : 'unknown'}
        </span>
      );
    } else if (token.startsWith('<t:')) {
      out.push(<React.Fragment key={k}>{formatTimestamp(token)}</React.Fragment>);
    } else if (token.startsWith(':')) {
      const name = token.slice(1, -1);
      const custom = ctx.customEmoji && ctx.customEmoji[name];
      const emoji = emojiForShortcode(name);
      if (custom && custom.url) {
        out.push(
          <img
            key={k}
            className="md-custom-emoji"
            src={mediaUrl(custom.url)}
            alt={`:${name}:`}
            title={`:${name}:`}
            draggable="false"
          />
        );
      } else if (emoji) {
        out.push(
          <span key={k} className="md-emoji" role="img" aria-label={name}>
            {emoji}
          </span>
        );
      } else {
        out.push(token);
      }
    } else {
      out.push(token);
    }
    last = m.index + token.length;
  }
  if (last < str.length) out.push(str.slice(last));
  return out;
}

const KEYWORDS = new Set(
  (
    'const let var function return if else for while import from export default class extends new await async try catch finally throw switch case break continue typeof instanceof in of do delete void yield static get set true false null undefined this super ' +
    'def elif pass lambda with as not and or is None True False print self ' +
    'SELECT FROM WHERE INSERT INTO UPDATE DELETE JOIN GROUP ORDER BY LIMIT VALUES SET CREATE TABLE ' +
    'public private protected int string bool struct type interface enum package func go defer chan map range ' +
    'fn mut pub use mod match impl trait return'
  ).split(/\s+/)
);

const HASH_COMMENT_LANGS = new Set(['py', 'python', 'bash', 'sh', 'shell', 'zsh', 'yaml', 'yml', 'rb', 'ruby', 'toml', 'dockerfile']);

function highlight(code, lang) {
  const l = String(lang || '').toLowerCase();
  const commentPart = HASH_COMMENT_LANGS.has(l) ? '#[^\\n]*' : '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/|<!--[\\s\\S]*?-->';
  const re = new RegExp(
    `(${commentPart})|("(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`)|(\\b\\d+(?:\\.\\d+)?\\b)|([A-Za-z_$][\\w$]*)|([{}()\\[\\],.;:+\\-*/%=<>!&|^~?]+)`,
    'g'
  );
  const out = [];
  let last = 0;
  let idx = 0;
  let m;
  while ((m = re.exec(code))) {
    if (m.index > last) out.push(code.slice(last, m.index));
    const tok = m[0];
    let cls = 'p';
    if (m[1]) cls = 'c';
    else if (m[2]) cls = 's';
    else if (m[3]) cls = 'n';
    else if (m[4]) cls = KEYWORDS.has(tok) || KEYWORDS.has(tok.toLowerCase()) ? 'k' : 'w';
    out.push(
      <span key={idx++} className={`tok-${cls}`}>
        {tok}
      </span>
    );
    last = m.index + tok.length;
  }
  if (last < code.length) out.push(code.slice(last));
  return out;
}

function CodeBlock({ code, lang }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  }
  return (
    <div className="md-codeblock">
      <div className="md-codeblock-head">
        <span className="md-codeblock-lang">{lang || 'text'}</span>
        <button className="md-codeblock-copy" onClick={copy} aria-label="Copy code">
          {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre>
        <code>{highlight(code, lang)}</code>
      </pre>
    </div>
  );
}

export function Markdown({ content, ctx = {} }) {
  const lines = String(content ?? '').split('\n');
  const blocks = [];
  let para = [];
  let key = 0;

  const pushBlock = (node) => blocks.push(node);
  const flushPara = () => {
    if (!para.length) return;
    const current = para;
    para = [];
    pushBlock(
      <p className="md-p" key={`p${key++}`}>
        {current.map((ln, i) => (
          <React.Fragment key={i}>
            {i > 0 ? <br /> : null}
            {renderInline(ln, ctx, 0)}
          </React.Fragment>
        ))}
      </p>
    );
  };
  const quoteLines = (arr) =>
    arr.map((ln, i) => (
      <React.Fragment key={i}>
        {i > 0 ? <br /> : null}
        {renderInline(ln, ctx, 0)}
      </React.Fragment>
    ));

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    const fence = /^```([\w+\-.#]*)\s*$/.exec(trimmed);
    if (fence) {
      flushPara();
      i++;
      const code = [];
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        code.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      pushBlock(<CodeBlock key={`c${key++}`} lang={fence[1]} code={code.join('\n')} />);
      continue;
    }

    if (!trimmed) {
      flushPara();
      i++;
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      flushPara();
      const level = heading[1].length;
      pushBlock(
        <div className={`md-h md-h${level}`} key={`h${key++}`}>
          {renderInline(heading[2], ctx, 0)}
        </div>
      );
      i++;
      continue;
    }

    const sub = /^-#\s+(.*)$/.exec(line);
    if (sub) {
      flushPara();
      pushBlock(
        <div className="md-subtext" key={`s${key++}`}>
          {renderInline(sub[1], ctx, 0)}
        </div>
      );
      i++;
      continue;
    }

    const triple = /^>>>\s?(.*)$/.exec(line);
    if (triple) {
      flushPara();
      const arr = [triple[1]];
      i++;
      while (i < lines.length) {
        arr.push(lines[i]);
        i++;
      }
      pushBlock(
        <blockquote className="md-quote" key={`q${key++}`}>
          {quoteLines(arr)}
        </blockquote>
      );
      continue;
    }

    if (/^>\s?/.test(line)) {
      flushPara();
      const arr = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        arr.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      pushBlock(
        <blockquote className="md-quote" key={`q${key++}`}>
          {quoteLines(arr)}
        </blockquote>
      );
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      flushPara();
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ''));
        i++;
      }
      pushBlock(
        <ul className="md-list" key={`ul${key++}`}>
          {items.map((it, j) => (
            <li key={j}>{renderInline(it, ctx, 0)}</li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      flushPara();
      const items = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
        i++;
      }
      pushBlock(
        <ol className="md-list md-ol" key={`ol${key++}`}>
          {items.map((it, j) => (
            <li key={j}>{renderInline(it, ctx, 0)}</li>
          ))}
        </ol>
      );
      continue;
    }

    para.push(line);
    i++;
  }
  flushPara();

  return <div className="md">{blocks}</div>;
}

export default Markdown;
