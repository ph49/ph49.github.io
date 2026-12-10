import React, { useEffect, useMemo } from 'react';
import userGuideRaw from '../../USER_GUIDE.md?raw';

export interface HelpGuideModalProps {
  open: boolean;
  onClose: () => void;
  onRestartWalkthrough: () => void;
}

interface ParsedBlock {
  type: 'h1' | 'h2' | 'p' | 'ul' | 'ol' | 'hr';
  id?: string;
  text?: string;
  items?: string[];
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function parseMarkdown(md: string): ParsedBlock[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const blocks: ParsedBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i++;
      continue;
    }
    if (line === '---') {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }
    if (line.startsWith('# ')) {
      const text = line.slice(2).trim();
      blocks.push({ type: 'h1', text, id: slugify(text) });
      i++;
      continue;
    }
    if (line.startsWith('## ')) {
      const text = line.slice(3).trim();
      blocks.push({ type: 'h2', text, id: slugify(text) });
      i++;
      continue;
    }
    if (line.startsWith('- ')) {
      const items: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('- ')) {
        items.push(lines[i].trim().slice(2));
        i++;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }
    if (/^\d+\.\s/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    const paraLines: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('- ') &&
      !/^\d+\.\s/.test(lines[i].trim()) &&
      lines[i].trim() !== '---'
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push({ type: 'p', text: paraLines.join(' ') });
  }

  return blocks;
}

function renderInline(text: string): React.ReactNode[] {
  // Lightweight safe inline renderer for **bold**, *italic*, and `code`
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return tokens.map((tok, idx) => {
    if (tok.startsWith('**') && tok.endsWith('**')) {
      return <strong key={idx}>{tok.slice(2, -2)}</strong>;
    }
    if (tok.startsWith('`') && tok.endsWith('`')) {
      return (
        <code key={idx} className="guide-code mono">
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith('*') && tok.endsWith('*')) {
      return <em key={idx}>{tok.slice(1, -1)}</em>;
    }
    return <React.Fragment key={idx}>{tok}</React.Fragment>;
  });
}

export const HelpGuideModal: React.FC<HelpGuideModalProps> = ({
  open,
  onClose,
  onRestartWalkthrough,
}) => {
  const blocks = useMemo(() => parseMarkdown(userGuideRaw), []);
  const sections = useMemo(
    () => blocks.filter((b): b is ParsedBlock & { id: string; text: string } => b.type === 'h2' && Boolean(b.id && b.text)),
    [blocks],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="the.good.life User Guide"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="help-modal">
        <div className="help-modal-header">
          <div>
            <span className="eyebrow-tag">Built-In Reference • Offline USER_GUIDE.md</span>
            <h2 className="section-serif">User Guide &amp; Methodology</h2>
          </div>
          <div className="btn-group">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                onClose();
                onRestartWalkthrough();
              }}
            >
              Restart Guided Walkthrough
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onClose}
              aria-label="Close User Guide"
            >
              Close ×
            </button>
          </div>
        </div>

        <div className="help-modal-body">
          <aside className="help-toc" aria-label="Guide chapters">
            <span className="toc-heading">Contents</span>
            {sections.map((sec) => (
              <a key={sec.id} href={`#guide-${sec.id}`} className="toc-link">
                {sec.text}
              </a>
            ))}
          </aside>

          <article className="help-content">
            {blocks.map((block, idx) => {
              if (block.type === 'hr') return <hr key={idx} className="guide-hr" />;
              if (block.type === 'h1') {
                return (
                  <h3 key={idx} className="guide-h1">
                    {block.text}
                  </h3>
                );
              }
              if (block.type === 'h2') {
                return (
                  <h4 key={idx} id={`guide-${block.id}`} className="guide-h2">
                    {block.text}
                  </h4>
                );
              }
              if (block.type === 'p' && block.text) {
                return (
                  <p key={idx} className="guide-p">
                    {renderInline(block.text)}
                  </p>
                );
              }
              if (block.type === 'ul' && block.items) {
                return (
                  <ul key={idx} className="guide-list">
                    {block.items.map((item, j) => (
                      <li key={j}>{renderInline(item)}</li>
                    ))}
                  </ul>
                );
              }
              if (block.type === 'ol' && block.items) {
                return (
                  <ol key={idx} className="guide-list">
                    {block.items.map((item, j) => (
                      <li key={j}>{renderInline(item)}</li>
                    ))}
                  </ol>
                );
              }
              return null;
            })}
          </article>
        </div>
      </div>
    </div>
  );
};
