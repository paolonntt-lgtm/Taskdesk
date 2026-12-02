import React, { useRef, useState, useCallback, useEffect, forwardRef, useImperativeHandle, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Box, IconButton, Tooltip, Divider, LinearProgress, Chip,
  Typography, Paper, List, ListItemButton, ListItemText, ListItemAvatar, Avatar,
  useTheme,
} from '@mui/material';
import {
  FormatBold, FormatItalic, FormatListBulleted, FormatListNumbered,
  Code, AttachFile, Close, InsertDriveFile, Image as ImageIcon,
  AlternateEmail, Tag, Group as GroupIcon,
} from '@mui/icons-material';
import { useLanguage } from '../contexts/LanguageContext';
import OneDriveAttachmentPicker, { type SelectedOneDriveFile } from './OneDriveAttachmentPicker';
import {
  ALLOWED_ATTACHMENT_TYPES,
  getAttachmentMimeType,
  getAttachmentValidationFailure,
  getMaxAttachmentSizeBytes,
  MAX_ATTACHMENT_SIZE_BYTES,
} from '../lib/attachmentRules';

export interface PendingAttachment {
  objectPath: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
}

interface RichCommentEditorProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  ticketId: number;
  onAttachmentsChange?: (attachments: PendingAttachment[]) => void;
  enableOneDrivePicker?: boolean;
  minRows?: number;
}

interface AutocompleteItem { kind: 'user' | 'group'; id?: number; name: string; avatarUrl?: string | null; }
interface AutocompleteTicket { id: number; title: string; }
type AutocompleteState =
  | { type: 'mention'; query: string; startIndex: number; results: AutocompleteItem[]; selectedIdx: number }
  | { type: 'ticket'; query: string; startIndex: number; results: AutocompleteTicket[]; selectedIdx: number }
  | null;

function wrapSelection(
  textarea: HTMLTextAreaElement,
  prefix: string,
  suffix: string,
  defaultText: string,
  onChange: (val: string) => void,
) {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const value = textarea.value;
  const selected = value.slice(start, end) || defaultText;
  const newValue = value.slice(0, start) + prefix + selected + suffix + value.slice(end);
  onChange(newValue);
  setTimeout(() => {
    textarea.focus();
    textarea.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
  }, 0);
}

function insertLinePrefix(
  textarea: HTMLTextAreaElement,
  prefix: string,
  onChange: (val: string) => void,
) {
  const { selectionStart: start, selectionEnd: end, value } = textarea;

  // Find the start of the first selected line
  const firstLineStart = value.lastIndexOf('\n', start - 1) + 1;
  // Find the end of the last selected line
  const lastLineEnd = value.indexOf('\n', end);
  const blockEnd = lastLineEnd === -1 ? value.length : lastLineEnd;

  const block = value.slice(firstLineStart, blockEnd);
  const lines = block.split('\n');

  const isNumbered = /^\d+\.\s/.test(prefix);

  // Detect whether all lines already have a list prefix (bullet or numbered)
  const allHavePrefix = lines.every((l) =>
    isNumbered ? /^\d+\.\s/.test(l) : l.startsWith(prefix),
  );

  let newBlock: string;
  if (allHavePrefix) {
    // Toggle off — strip the prefix from every line
    newBlock = lines
      .map((l) => (isNumbered ? l.replace(/^\d+\.\s/, '') : l.slice(prefix.length)))
      .join('\n');
  } else {
    // Add prefix to every line, with auto-numbering for ordered lists
    let counter = 1;
    newBlock = lines
      .map((l) => {
        const stripped = isNumbered ? l.replace(/^\d+\.\s/, '') : l.startsWith(prefix) ? l.slice(prefix.length) : l;
        return isNumbered ? `${counter++}. ${stripped}` : prefix + stripped;
      })
      .join('\n');
  }

  const newValue = value.slice(0, firstLineStart) + newBlock + value.slice(blockEnd);
  onChange(newValue);

  // Restore / adjust selection
  const lengthDiff = newBlock.length - block.length;
  setTimeout(() => {
    textarea.focus();
    const newStart = Math.max(firstLineStart, start + (allHavePrefix ? -prefix.length : prefix.length));
    const newEnd = end + lengthDiff;
    textarea.setSelectionRange(newStart, Math.max(newStart, newEnd));
  }, 0);
}

async function requestPresignedUrl(
  file: File,
  uploadRequestError: string,
  contentType = file.type || 'application/octet-stream',
): Promise<{ uploadURL: string; objectPath: string }> {
  const res = await fetch('/api/storage/uploads/request-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: file.name, size: file.size, contentType }),
  });
  if (!res.ok) throw new Error(uploadRequestError);
  return res.json();
}

async function uploadToPresignedUrl(
  file: File,
  url: string,
  uploadFileError: string,
  contentType = file.type || 'application/octet-stream',
): Promise<void> {
  const res = await fetch(url, {
    method: 'PUT',
    body: file,
    headers: { 'Content-Type': contentType },
  });
  if (!res.ok) throw new Error(uploadFileError);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface RichCommentEditorHandle {
  focus: () => void;
  focusEnd: () => void;
}

export const RichCommentEditor = forwardRef<RichCommentEditorHandle, RichCommentEditorProps>(function RichCommentEditor({
  value,
  onChange,
  placeholder,
  onAttachmentsChange,
  enableOneDrivePicker = false,
  minRows = 3,
  ticketId,
}: RichCommentEditorProps, ref) {
  const { t } = useLanguage();
  const tr = t.richEditor;
  const theme = useTheme();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useImperativeHandle(ref, () => ({
    focus: () => {
      textareaRef.current?.focus();
      textareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
    focusEnd: () => {
      const ta = textareaRef.current;
      if (!ta) return;
      ta.focus();
      const len = ta.value.length;
      ta.setSelectionRange(len, len);
      ta.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
  }), []);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [autocomplete, setAutocomplete] = useState<AutocompleteState>(null);
  const [allUsers, setAllUsers] = useState<AutocompleteItem[]>([]);
  const [allGroups, setAllGroups] = useState<AutocompleteItem[]>([]);
  const [dropdownPos, setDropdownPos] = useState<{ top: number; left: number; width: number } | null>(null);

  // Load users and groups once
  useEffect(() => {
    fetch('/api/users', { credentials: 'include' })
      .then((r) => r.json())
      .then((users: any[]) => setAllUsers(users.map((u) => ({ kind: 'user' as const, id: u.id, name: u.name, avatarUrl: u.avatarUrl }))))
      .catch(() => {});
    fetch('/api/settings/groups', { credentials: 'include' })
      .then((r) => r.json())
      .then((data: any) => {
        const names: string[] = Array.isArray(data?.value) ? data.value : Array.isArray(data) ? data : [];
        setAllGroups(names.map((n) => ({ kind: 'group' as const, name: n })));
      })
      .catch(() => {});
  }, []);

  const action = useCallback((fn: (ta: HTMLTextAreaElement) => void) => {
    if (textareaRef.current) fn(textareaRef.current);
  }, []);

  const closeAutocomplete = useCallback(() => setAutocomplete(null), []);

  const insertMention = useCallback((item: AutocompleteItem) => {
    if (!autocomplete || autocomplete.type !== 'mention') return;
    const ta = textareaRef.current;
    if (!ta) return;
    const before = value.slice(0, autocomplete.startIndex);
    const after = value.slice(ta.selectionStart);
    const tag = `@[${item.name}]`;
    const newVal = before + tag + ' ' + after;
    onChange(newVal);
    closeAutocomplete();
    setTimeout(() => {
      ta.focus();
      const pos = autocomplete.startIndex + tag.length + 1;
      ta.setSelectionRange(pos, pos);
    }, 0);
  }, [autocomplete, value, onChange, closeAutocomplete]);

  const insertTicketRef = useCallback((ticket: AutocompleteTicket) => {
    if (!autocomplete || autocomplete.type !== 'ticket') return;
    const ta = textareaRef.current;
    if (!ta) return;
    const before = value.slice(0, autocomplete.startIndex);
    const after = value.slice(ta.selectionStart);
    const tag = `[#${(ticket as any).ticketNumber ?? ticket.id} ${ticket.title}](/tickets/${ticket.id})`;
    const newVal = before + tag + ' ' + after;
    onChange(newVal);
    closeAutocomplete();
    setTimeout(() => {
      ta.focus();
      const pos = autocomplete.startIndex + tag.length + 1;
      ta.setSelectionRange(pos, pos);
    }, 0);
  }, [autocomplete, value, onChange, closeAutocomplete]);

  const handleTextChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newVal = e.target.value;
    onChange(newVal);
    const cursor = e.target.selectionStart;

    // Find trigger character before cursor
    const textBefore = newVal.slice(0, cursor);

    // Check for @mention
    const mentionMatch = textBefore.match(/@([^\s@#]*)$/);
    if (mentionMatch) {
      const query = mentionMatch[1].toLowerCase();
      const startIndex = cursor - mentionMatch[0].length;
      const matchedUsers = allUsers.filter((u) => u.name.toLowerCase().includes(query));
      const matchedGroups = allGroups.filter((g) => g.name.toLowerCase().includes(query));
      const results = [...matchedUsers, ...matchedGroups].slice(0, 8);
      setAutocomplete({ type: 'mention', query, startIndex, results, selectedIdx: 0 });
      return;
    }

    // Check for #ticket (digits or letters for title search)
    const ticketMatch = textBefore.match(/#([\w]*)$/);
    if (ticketMatch) {
      const query = ticketMatch[1];
      const startIndex = cursor - ticketMatch[0].length;
      // Fetch ticket suggestions — search by number or title
      const searchParam = query ? `search=${encodeURIComponent(query)}&` : '';
      fetch(`/api/tickets?${searchParam}limit=20`, { credentials: 'include' })
        .then((r) => r.json())
        .then((data: any) => {
          const all: AutocompleteTicket[] = (data.tickets ?? data ?? [])
            .map((t: any) => ({ id: t.id, title: t.title }));
          // When query is numeric, sort exact ID match first
          const sorted = query && /^\d+$/.test(query)
            ? [...all].sort((a, b) => {
                const aMatch = a.id === parseInt(query, 10) ? -1 : 0;
                const bMatch = b.id === parseInt(query, 10) ? 1 : 0;
                return aMatch + bMatch;
              })
            : all;
          setAutocomplete({ type: 'ticket', query, startIndex, results: sorted.slice(0, 15), selectedIdx: 0 });
        })
        .catch(() => closeAutocomplete());
      return;
    }

    closeAutocomplete();
  }, [onChange, allUsers, allGroups, closeAutocomplete]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (autocomplete) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAutocomplete((a) => a ? { ...a, selectedIdx: Math.min(a.selectedIdx + 1, a.results.length - 1) } : null);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAutocomplete((a) => a ? { ...a, selectedIdx: Math.max(a.selectedIdx - 1, 0) } : null);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        if (autocomplete.type === 'mention') {
          const item = (autocomplete.results as AutocompleteItem[])[autocomplete.selectedIdx];
          if (item) insertMention(item);
        } else {
          const ticket = (autocomplete.results as AutocompleteTicket[])[autocomplete.selectedIdx];
          if (ticket) insertTicketRef(ticket);
        }
        return;
      }
      if (e.key === 'Escape') {
        closeAutocomplete();
        return;
      }
    }

    // Auto-continue lists on Enter
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      const ta = textareaRef.current;
      if (ta) {
        const cursor = ta.selectionStart;
        const textBefore = ta.value.slice(0, cursor);
        const lineStart = textBefore.lastIndexOf('\n') + 1;
        const currentLine = textBefore.slice(lineStart);

        const numberedMatch = currentLine.match(/^(\d+)\. (.*)/);
        const bulletMatch = currentLine.match(/^([-*]) (.*)/);

        if (numberedMatch) {
          e.preventDefault();
          const lineContent = numberedMatch[2];
          if (lineContent.trim() === '') {
            // Empty list item → exit list: remove the prefix
            const newVal = ta.value.slice(0, lineStart) + '\n' + ta.value.slice(cursor);
            onChange(newVal);
            setTimeout(() => {
              const pos = lineStart + 1;
              ta.setSelectionRange(pos, pos);
            }, 0);
          } else {
            const nextNum = parseInt(numberedMatch[1], 10) + 1;
            const insert = `\n${nextNum}. `;
            const newVal = ta.value.slice(0, cursor) + insert + ta.value.slice(ta.selectionEnd);
            onChange(newVal);
            setTimeout(() => {
              const pos = cursor + insert.length;
              ta.setSelectionRange(pos, pos);
            }, 0);
          }
          return;
        }

        if (bulletMatch) {
          e.preventDefault();
          const lineContent = bulletMatch[2];
          if (lineContent.trim() === '') {
            // Empty list item → exit list: remove the prefix
            const newVal = ta.value.slice(0, lineStart) + '\n' + ta.value.slice(cursor);
            onChange(newVal);
            setTimeout(() => {
              const pos = lineStart + 1;
              ta.setSelectionRange(pos, pos);
            }, 0);
          } else {
            const marker = bulletMatch[1];
            const insert = `\n${marker} `;
            const newVal = ta.value.slice(0, cursor) + insert + ta.value.slice(ta.selectionEnd);
            onChange(newVal);
            setTimeout(() => {
              const pos = cursor + insert.length;
              ta.setSelectionRange(pos, pos);
            }, 0);
          }
          return;
        }
      }
    }

    if ((e.ctrlKey || e.metaKey) && e.key === 'b') {
      e.preventDefault();
      action(ta => wrapSelection(ta, '**', '**', 'testo', onChange));
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'i') {
      e.preventDefault();
      action(ta => wrapSelection(ta, '*', '*', 'testo', onChange));
    }
  }, [autocomplete, insertMention, insertTicketRef, closeAutocomplete, action, onChange]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;

    setUploadError(null);
    const errors: string[] = [];
    const toUpload: Array<{ file: File; mimeType: string }> = [];

    for (const file of files) {
      const mimeType = getAttachmentMimeType(file.name, file.type);
      const failure = getAttachmentValidationFailure(mimeType, file.size);
      if (failure === 'type') {
        errors.push(`${file.name}: ${tr.uploadTypeError}`);
        continue;
      }
      if (failure === 'size') {
        errors.push(`${file.name}: ${tr.uploadSizeError.replace('{max}', String(getMaxAttachmentSizeBytes(mimeType) / (1024 * 1024)))}`);
        continue;
      }
      toUpload.push({ file, mimeType });
    }

    if (errors.length) { setUploadError(errors.join('; ')); }
    if (!toUpload.length) return;

    setUploading(true);
    const uploaded: PendingAttachment[] = [];

    for (const { file, mimeType } of toUpload) {
      try {
        const { uploadURL, objectPath } = await requestPresignedUrl(file, tr.uploadRequestError, mimeType);
        await uploadToPresignedUrl(file, uploadURL, tr.uploadFileError, mimeType);
        uploaded.push({ objectPath, fileName: file.name, fileSize: file.size, mimeType });
      } catch (err: any) {
        errors.push(`${file.name}: ${err.message}`);
      }
    }

    if (errors.length) setUploadError(errors.join('; '));

    const next = [...pendingAttachments, ...uploaded];
    setPendingAttachments(next);
    onAttachmentsChange?.(next);
    setUploading(false);
  };

  const importOneDriveFiles = async (selected: SelectedOneDriveFile[]) => {
    setUploadError(null);
    setUploading(true);
    const uploaded: PendingAttachment[] = [];
    const errors: string[] = [];
    try {
      for (const selectedFile of selected) {
        try {
          const query = new URLSearchParams();
          selectedFile.path.forEach(({ id }) => query.append('path', id));
          const suffix = query.size ? `?${query.toString()}` : '';
          const response = await fetch(
            `/api/onedrive/folders/${selectedFile.ownerUserId}/items/${encodeURIComponent(selectedFile.item.id)}/content${suffix}`,
            { credentials: 'include', cache: 'no-store' },
          );
          if (!response.ok) {
            if (response.status === 413) {
              throw new Error(tr.uploadSizeError.replace('{max}', String(MAX_ATTACHMENT_SIZE_BYTES / (1024 * 1024))));
            }
            if (response.status === 415) throw new Error(tr.uploadTypeError);
            const body = await response.json().catch(() => ({}));
            throw new Error(body.error || tr.oneDriveDownloadError);
          }
          const blob = await response.blob();
          const suppliedMimeType = response.headers.get('X-File-Content-Type')
            || selectedFile.item.mimeType
            || blob.type
            || 'application/octet-stream';
          const mimeType = getAttachmentMimeType(selectedFile.item.name, suppliedMimeType);
          const failure = getAttachmentValidationFailure(mimeType, blob.size, MAX_ATTACHMENT_SIZE_BYTES);
          if (failure === 'type') throw new Error(tr.uploadTypeError);
          if (failure === 'size') {
            throw new Error(tr.uploadSizeError.replace('{max}', String(MAX_ATTACHMENT_SIZE_BYTES / (1024 * 1024))));
          }
          const file = new File([blob], selectedFile.item.name, { type: mimeType });
          const { uploadURL, objectPath } = await requestPresignedUrl(file, tr.uploadRequestError, mimeType);
          await uploadToPresignedUrl(file, uploadURL, tr.uploadFileError, mimeType);
          uploaded.push({ objectPath, fileName: file.name, fileSize: file.size, mimeType: file.type });
        } catch (error) {
          errors.push(`${selectedFile.item.name}: ${error instanceof Error ? error.message : tr.oneDriveDownloadError}`);
        }
      }
    } finally {
      setUploading(false);
    }
    if (errors.length) setUploadError(errors.join('; '));
    const next = [...pendingAttachments, ...uploaded];
    setPendingAttachments(next);
    onAttachmentsChange?.(next);
  };

  const removeAttachment = (idx: number) => {
    const next = pendingAttachments.filter((_, i) => i !== idx);
    setPendingAttachments(next);
    onAttachmentsChange?.(next);
  };

  const isImage = (mime: string) => mime.startsWith('image/');

  const hasResults = autocomplete && autocomplete.results.length > 0;

  // Calculate dropdown position relative to viewport whenever autocomplete opens
  useEffect(() => {
    if (!hasResults || !wrapperRef.current) { setDropdownPos(null); return; }
    const rect = wrapperRef.current.getBoundingClientRect();
    const DROPDOWN_HEIGHT = 260;
    const spaceAbove = rect.top;
    const spaceBelow = window.innerHeight - rect.bottom;
    let top: number;
    if (spaceAbove >= DROPDOWN_HEIGHT || spaceAbove > spaceBelow) {
      // show above
      top = rect.top - DROPDOWN_HEIGHT - 4;
    } else {
      // show below
      top = rect.bottom + 4;
    }
    setDropdownPos({ top, left: rect.left, width: rect.width });
  }, [hasResults]);

  return (
    <Box ref={wrapperRef} sx={{ position: 'relative' }}>
      <Paper variant="outlined" sx={{ borderRadius: 1, overflow: 'hidden' }}>
        {/* Textarea */}
        <textarea
          ref={textareaRef}
          value={value}
          onChange={handleTextChange}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          rows={minRows}
          style={{
            width: '100%',
            border: 'none',
            outline: 'none',
            resize: 'vertical',
            padding: '12px',
            fontFamily: 'inherit',
            fontSize: '0.875rem',
            lineHeight: 1.6,
            boxSizing: 'border-box',
            background: 'transparent',
            color: 'inherit',
            minHeight: `${minRows * 1.6 * 14 + 24}px`,
          }}
        />

        {/* Toolbar */}
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.25,
            px: 1,
            py: 0.5,
            bgcolor: theme.palette.mode === 'dark' ? '#1e2330' : 'grey.50',
            borderTop: '1px solid',
            borderColor: 'divider',
            flexWrap: 'wrap',
          }}
        >
          <Tooltip title={tr.bold}>
            <IconButton size="small" onMouseDown={e => { e.preventDefault(); action(ta => wrapSelection(ta, '**', '**', 'testo', onChange)); }}>
              <FormatBold fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title={tr.italic}>
            <IconButton size="small" onMouseDown={e => { e.preventDefault(); action(ta => wrapSelection(ta, '*', '*', 'testo', onChange)); }}>
              <FormatItalic fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title={tr.code}>
            <IconButton size="small" onMouseDown={e => { e.preventDefault(); action(ta => wrapSelection(ta, '`', '`', 'codice', onChange)); }}>
              <Code fontSize="small" />
            </IconButton>
          </Tooltip>
          <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
          <Tooltip title={tr.bulletList}>
            <IconButton size="small" onMouseDown={e => { e.preventDefault(); action(ta => insertLinePrefix(ta, '- ', onChange)); }}>
              <FormatListBulleted fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title={tr.numberedList}>
            <IconButton size="small" onMouseDown={e => { e.preventDefault(); action(ta => insertLinePrefix(ta, '1. ', onChange)); }}>
              <FormatListNumbered fontSize="small" />
            </IconButton>
          </Tooltip>
          <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
          <Tooltip title={tr.attach}>
            <IconButton size="small" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
              <AttachFile fontSize="small" />
            </IconButton>
          </Tooltip>
          {enableOneDrivePicker && (
            <OneDriveAttachmentPicker onSelect={(files) => void importOneDriveFiles(files)} disabled={uploading} />
          )}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ALLOWED_ATTACHMENT_TYPES.join(',')}
            style={{ display: 'none' }}
            onChange={handleFileChange}
          />
        </Box>

        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 1.5, py: 0.5 }}>
          {tr.videoCompressionHint}
        </Typography>

        {/* Tagging hint bar */}
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            px: 1.5,
            py: 0.75,
            bgcolor: theme.palette.mode === 'dark' ? 'rgba(37,99,235,0.12)' : 'rgba(37,99,235,0.06)',
            borderTop: '1px solid',
            borderColor: theme.palette.mode === 'dark' ? 'rgba(37,99,235,0.25)' : 'rgba(37,99,235,0.15)',
            flexWrap: 'wrap',
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
            <AlternateEmail sx={{ fontSize: 14, color: 'primary.main' }} />
            <Typography variant="caption" sx={{ color: 'primary.main', fontWeight: 600, fontSize: '0.75rem' }}>
              {tr.mentionAtName} / {tr.mentionAtGroup}
            </Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: '0.72rem' }}>
              — {tr.mentionHint}
            </Typography>
          </Box>
          <Divider orientation="vertical" flexItem sx={{ borderColor: 'divider' }} />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
            <Tag sx={{ fontSize: 14, color: 'primary.main' }} />
            <Typography variant="caption" sx={{ color: 'primary.main', fontWeight: 600, fontSize: '0.75rem' }}>
              #42
            </Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: '0.72rem' }}>
              — {tr.ticketHint}
            </Typography>
          </Box>
        </Box>
      </Paper>

      {/* Autocomplete dropdown — rendered via Portal to avoid overflow clipping */}
      {hasResults && dropdownPos && createPortal(
        <Paper
          ref={dropdownRef}
          elevation={8}
          sx={{
            position: 'fixed',
            top: dropdownPos.top,
            left: dropdownPos.left,
            width: dropdownPos.width,
            zIndex: 1500,
            maxWidth: 400,
            maxHeight: 260,
            overflowY: 'auto',
            borderRadius: 2,
            border: '1px solid',
            borderColor: 'divider',
          }}
        >
          <Box sx={{ px: 1.5, py: 0.75, bgcolor: 'background.paper', borderBottom: '1px solid', borderColor: 'divider', position: 'sticky', top: 0, zIndex: 1 }}>
            <Typography variant="caption" color="text.secondary" fontWeight={600}>
              {autocomplete!.type === 'mention' ? tr.mentionDropdownTitle : tr.ticketDropdownTitle}
            </Typography>
          </Box>
          <List dense disablePadding>
            {autocomplete!.type === 'mention'
              ? (autocomplete!.results as AutocompleteItem[]).map((item, idx) => (
                <ListItemButton
                  key={item.kind === 'user' ? `u-${item.id}` : `g-${item.name}`}
                  selected={idx === autocomplete!.selectedIdx}
                  onMouseDown={(e) => { e.preventDefault(); insertMention(item); }}
                  sx={{ py: 0.75 }}
                >
                  <ListItemAvatar sx={{ minWidth: 36 }}>
                    {item.kind === 'group'
                      ? <Avatar sx={{ width: 26, height: 26, fontSize: '0.75rem', bgcolor: 'secondary.main' }}><GroupIcon sx={{ fontSize: 14 }} /></Avatar>
                      : <Avatar src={item.avatarUrl ?? undefined} sx={{ width: 26, height: 26, fontSize: '0.75rem', bgcolor: 'primary.main' }}>{item.name.charAt(0)}</Avatar>
                    }
                  </ListItemAvatar>
                  <ListItemText
                    primary={item.name}
                    secondary={item.kind === 'group' ? tr.groupLabel : undefined}
                    primaryTypographyProps={{ fontSize: '0.85rem' }}
                    secondaryTypographyProps={{ fontSize: '0.7rem' }}
                  />
                </ListItemButton>
              ))
              : (autocomplete!.results as AutocompleteTicket[]).map((ticket, idx) => (
                <ListItemButton
                  key={ticket.id}
                  selected={idx === autocomplete!.selectedIdx}
                  onMouseDown={(e) => { e.preventDefault(); insertTicketRef(ticket); }}
                  sx={{ py: 0.75 }}
                >
                  <ListItemText
                    primary={<><Box component="span" sx={{ fontWeight: 700, color: 'primary.main' }}>#{(ticket as any).ticketNumber ?? ticket.id}</Box> {ticket.title}</>}
                    primaryTypographyProps={{ fontSize: '0.85rem', noWrap: true }}
                  />
                </ListItemButton>
              ))
            }
          </List>
        </Paper>,
        document.body
      )}

      {uploading && <LinearProgress sx={{ mt: 0.5, borderRadius: 1 }} />}

      {uploadError && (
        <Typography variant="caption" color="error" sx={{ mt: 0.5, display: 'block' }}>
          {uploadError}
        </Typography>
      )}

      {pendingAttachments.length > 0 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
          {pendingAttachments.map((a, idx) => (
            <Chip
              key={idx}
              icon={isImage(a.mimeType) ? <ImageIcon fontSize="small" /> : <InsertDriveFile fontSize="small" />}
              label={`${a.fileName} (${formatBytes(a.fileSize)})`}
              size="small"
              variant="outlined"
              onDelete={() => removeAttachment(idx)}
              deleteIcon={<Close />}
              sx={{ maxWidth: 280 }}
            />
          ))}
        </Box>
      )}
    </Box>
  );
});
