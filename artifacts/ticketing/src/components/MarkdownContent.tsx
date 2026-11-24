import { Fragment, useId, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Avatar, Box, Button, Collapse, Divider, Paper, Typography } from '@mui/material';
import { useLocation } from 'wouter';
import {
  compactEmailDetailLinks,
  formatEmailMessage,
  parseEmailHeaderDetails,
  splitEmailBodySections,
  splitEmailThreadDetails,
} from '../lib/emailDisplay';
import { resolveMentionUser } from '../lib/ticketMentions';
import { useLanguage } from '../contexts/LanguageContext';

interface MarkdownContentProps {
  content: string;
  onTicketClick?: (ticketId: number) => void;
  forceUnorderedLists?: boolean;
  compactHeadings?: boolean;
  mentionUsers?: readonly { id: number; name: string }[];
}

// Matches descriptions/comments injected by the inbound email pipeline
const EMAIL_HEADER_RE = /^[\u{1F4E7}\u{1F510}]/u; // 📧 or 🔏
const EMAIL_SEPARATOR = '\n\n---\n\n';

/**
 * Split email-originated content into [header, body].
 * Returns null when the content was not created by the email pipeline.
 */
function splitEmailContent(text: string): { header: string; body: string } | null {
  if (!EMAIL_HEADER_RE.test(text)) return null;
  const sepIdx = text.indexOf(EMAIL_SEPARATOR);
  if (sepIdx === -1) return null;
  return {
    header: text.slice(0, sepIdx).trim(),
    body: text.slice(sepIdx + EMAIL_SEPARATOR.length),
  };
}

export function preprocessContent(text: string): string {
  const protectedSegments: string[] = [];
  let result = text.replace(/(`[^`]*`|\[[^\]]+\]\([^)]+\))/g, (segment) => {
    const index = protectedSegments.push(segment) - 1;
    return `\u0000${index}\u0000`;
  });
  // Convert @[Name Surname] mentions to markdown links without the visible @.
  // The renderer resolves the name against the active workspace collaborators.
  result = result.replace(/@\[([^\]]+)\]/g, (_, name: string) => `[${name}](#mention-${encodeURIComponent(name)})`);
  // Convert #123 ticket references to markdown links, but not inside existing links or code
  result = result.replace(/(?<!\[)(?<!\()#(\d+)\b/g, '[#$1](/tickets/$1)');
  // Auto-link bare URLs that are not already inside a markdown link or code span
  // Matches http(s):// URLs not preceded by ]( (already a link) or ` (code)
  result = result.replace(/(?<![`\](\[])https?:\/\/[^\s<>"'`)\]]+/g, (url) => {
    // Trim trailing punctuation that is likely not part of the URL
    const trimmed = url.replace(/[.,;:!?]+$/, '');
    return `[${trimmed}](${trimmed})`;
  });
  return result.replace(/\u0000(\d+)\u0000/g, (_, index: string) => protectedSegments[Number(index)]);
}

function InternalLink({
  href,
  children,
  onTicketClick,
  mentionUsers,
}: {
  href?: string;
  children?: React.ReactNode;
  onTicketClick?: (ticketId: number) => void;
  mentionUsers?: readonly { id: number; name: string }[];
}) {
  const [, setLocation] = useLocation();
  if (href?.startsWith('#mention-')) {
    let mentionedName = href.slice('#mention-'.length);
    try {
      mentionedName = decodeURIComponent(mentionedName);
    } catch {
      // Keep malformed or legacy mention text readable without linking it.
    }
    const mentionedUser = resolveMentionUser(mentionedName, mentionUsers);
    const mentionStyle = {
      display: 'inline-block',
      bgcolor: 'primary.50',
      color: 'primary.700',
      fontWeight: 600,
      fontSize: '0.82rem',
      px: 0.6,
      py: 0.1,
      borderRadius: 1,
      border: '1px solid',
      borderColor: 'primary.200',
      lineHeight: 1.4,
    };

    if (mentionedUser) {
      const profileHref = `/users/${mentionedUser.id}`;
      return (
        <Box
          component="a"
          href={profileHref}
          data-testid={`link-profile-${mentionedUser.id}`}
          onClick={(event: React.MouseEvent) => {
            event.preventDefault();
            setLocation(profileHref);
          }}
          sx={{
            ...mentionStyle,
            cursor: 'pointer',
            textDecoration: 'none',
            '&:hover': { textDecoration: 'underline' },
            '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
          }}
        >
          {mentionedName}
        </Box>
      );
    }

    return (
      <Box
        component="span"
        sx={mentionStyle}
      >
        {mentionedName}
      </Box>
    );
  }
  if (href?.startsWith('/tickets/')) {
    return (
      <Box
        component="a"
        href={href}
        onClick={(e: React.MouseEvent) => {
          e.preventDefault();
          const ticketId = href.match(/^\/tickets\/(\d+)/)?.[1];
          if (ticketId && onTicketClick) onTicketClick(Number(ticketId));
          else setLocation(href);
        }}
        sx={{ color: 'primary.main', cursor: 'pointer', textDecoration: 'underline', wordBreak: 'break-word' }}
      >
        {children}
      </Box>
    );
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" style={{ wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
      {children}
    </a>
  );
}

const getMarkdownComponents = (
  onTicketClick?: (ticketId: number) => void,
  forceUnorderedLists = false,
  mentionUsers?: readonly { id: number; name: string }[],
) => ({
  a: ({ href, children }: { href?: string; children?: React.ReactNode }) => (
    <InternalLink href={href} onTicketClick={onTicketClick} mentionUsers={mentionUsers}>{children}</InternalLink>
  ),
  ...(forceUnorderedLists
    ? {
        ol: ({ children }: { children?: React.ReactNode }) => <ul>{children}</ul>,
      }
    : {}),
});

const baseSx = {
  fontSize: '0.9375rem',
  lineHeight: 1.65,
  wordBreak: 'break-word' as const,
  overflowWrap: 'anywhere' as const,
  '& p': { m: 0, mb: 0.5 },
  '& p:last-child': { mb: 0 },
  '& strong': { fontWeight: 700 },
  '& em': { fontStyle: 'italic' },
  '& code': {
    fontFamily: 'monospace',
    bgcolor: 'grey.100',
    px: 0.5,
    py: 0.25,
    borderRadius: 0.5,
    fontSize: '0.8rem',
  },
  '& ul': { pl: 2.5, my: 0.5, listStyleType: 'disc' },
  '& ol': { pl: 2.5, my: 0.5, listStyleType: 'decimal' },
  '& ul ul': { listStyleType: 'circle' },
  '& ul ul ul': { listStyleType: 'square' },
  '& li': { mb: 0.25, display: 'list-item' },
  '& a': { color: 'primary.main', wordBreak: 'break-word', overflowWrap: 'anywhere' },
  '& pre': {
    bgcolor: 'grey.100',
    p: 1,
    borderRadius: 1,
    overflowX: 'auto',
    my: 0.5,
    '& code': { bgcolor: 'transparent', px: 0, py: 0 },
  },
  '& blockquote': {
    borderLeft: '3px solid',
    borderColor: 'grey.300',
    pl: 1.5,
    ml: 0,
    color: 'text.secondary',
  },
  '& hr': { border: 'none', borderTop: '1px solid', borderColor: 'divider', my: 1.5 },
};

// Slightly more generous paragraph spacing for plain-text email bodies
const emailBodySx = {
  ...baseSx,
  '& p': { m: 0, mb: 1 },
  '& p:last-child': { mb: 0 },
};

const compactHeadingSx = {
  '& h1, & h2, & h3': {
    lineHeight: 1.25,
    mt: 0,
    mb: 0.75,
  },
  '& h1': { fontSize: { xs: '1.15rem', sm: '1.35rem' } },
  '& h2': { fontSize: { xs: '1.05rem', sm: '1.2rem' } },
  '& h3': { fontSize: { xs: '1rem', sm: '1.1rem' } },
};

function HiddenEmailDetails({
  children,
  showLabel,
  hideLabel,
}: {
  children: React.ReactNode;
  showLabel: string;
  hideLabel: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();

  return (
    <Box>
      <Button
        size="small"
        aria-expanded={expanded}
        aria-controls={contentId}
        onClick={() => setExpanded((value) => !value)}
        sx={{ minHeight: 32, px: 0.5, fontSize: '0.75rem', textTransform: 'none' }}
      >
        {expanded ? hideLabel : showLabel}
      </Button>
      <Collapse id={contentId} in={expanded} unmountOnExit>
        {children}
      </Collapse>
    </Box>
  );
}

export function MarkdownContent({
  content,
  onTicketClick,
  forceUnorderedLists = false,
  compactHeadings = false,
  mentionUsers,
}: MarkdownContentProps) {
  const { lang } = useLanguage();
  const emailParts = splitEmailContent(content);
  const mdComponents = getMarkdownComponents(onTicketClick, forceUnorderedLists, mentionUsers);

  if (emailParts) {
    const bodySections = splitEmailBodySections(emailParts.body);
    const threadDetails = splitEmailThreadDetails(bodySections.details);
    const emailHeaders = parseEmailHeaderDetails(bodySections.metadata);
    const structuredHeaderValues = Object.values(emailHeaders).filter(Boolean);
    const primarySender = emailHeaders.from || (lang === 'it' ? 'Messaggio email' : 'Email message');
    const senderInitial = primarySender.match(/[\p{L}\p{N}]/u)?.[0]?.toLocaleUpperCase() ?? '✉';
    const signatureAndFooter = [bodySections.signature, threadDetails.signatureAndFooter]
      .filter(Boolean)
      .join('\n\n');
    const showSignatureLabel = lang === 'it' ? 'Mostra firma e footer' : 'Show signature and footer';
    const hideSignatureLabel = lang === 'it' ? 'Nascondi firma e footer' : 'Hide signature and footer';
    const showMetadataLabel = lang === 'it' ? 'Mostra intestazioni originali' : 'Show original headers';
    const hideMetadataLabel = lang === 'it' ? 'Nascondi intestazioni originali' : 'Hide original headers';
    const showQuotedEmailsLabel = lang === 'it' ? 'Mostra email precedenti' : 'Show previous emails';
    const hideQuotedEmailsLabel = lang === 'it' ? 'Nascondi email precedenti' : 'Hide previous emails';
    const renderHiddenSignature = (text: string) => text ? (
      <HiddenEmailDetails showLabel={showSignatureLabel} hideLabel={hideSignatureLabel}>
        <Box
          sx={{
            ...emailBodySx,
            fontSize: '0.68rem',
            lineHeight: 1.3,
            color: 'text.secondary',
            fontWeight: 400,
            '& p': { m: 0, mb: 0.25, fontSize: 'inherit', lineHeight: 'inherit' },
            '& p:last-child': { mb: 0 },
            '& em, & strong, & a, & li': { fontSize: 'inherit', lineHeight: 'inherit' },
            '& a': { fontSize: '0.62rem', color: 'text.secondary' },
            '& ul, & ol': { pl: 2, my: 0.25 },
          }}
        >
          <ReactMarkdown components={mdComponents as any}>
            {preprocessContent(compactEmailDetailLinks(text))}
          </ReactMarkdown>
        </Box>
      </HiddenEmailDetails>
    ) : null;
    return (
      <Paper
        variant="outlined"
        sx={{
          borderRadius: 2,
          overflow: 'hidden',
          bgcolor: 'background.paper',
          borderColor: 'divider',
        }}
      >
        <Box sx={{ px: 2, py: 1.5, bgcolor: 'grey.50', borderBottom: '1px solid', borderColor: 'divider' }}>
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25, minWidth: 0 }}>
            <Avatar
              aria-hidden="true"
              sx={{ width: 38, height: 38, flexShrink: 0, bgcolor: 'primary.main', fontSize: '0.9rem', fontWeight: 700 }}
            >
              {senderInitial}
            </Avatar>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 650, overflowWrap: 'anywhere' }}>
                {primarySender}
              </Typography>
              {emailHeaders.to && (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                  {lang === 'it' ? 'A: ' : 'To: '}{emailHeaders.to}
                </Typography>
              )}
              {emailHeaders.subject && (
                <Typography variant="body2" sx={{ mt: 0.6, fontWeight: 600, overflowWrap: 'anywhere' }}>
                  {emailHeaders.subject}
                </Typography>
              )}
            </Box>
            {emailHeaders.date && (
              <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0, textAlign: 'right', maxWidth: '35%' }}>
                {emailHeaders.date}
              </Typography>
            )}
          </Box>
          <Box sx={{ mt: 1, ml: { xs: 0, sm: '3.3rem' }, fontSize: '0.72rem', lineHeight: 1.4, color: 'text.secondary', '& p': { m: 0 } }}>
            <ReactMarkdown components={mdComponents as any}>
              {preprocessContent(emailParts.header)}
            </ReactMarkdown>
          </Box>
        </Box>

        {bodySections.metadata && (
          <Box sx={{ px: 2, pt: structuredHeaderValues.length > 0 ? 0.25 : 1 }}>
            <HiddenEmailDetails showLabel={showMetadataLabel} hideLabel={hideMetadataLabel}>
              <Box sx={{ fontSize: '0.74rem', lineHeight: 1.45, color: 'text.secondary', pb: 1 }}>
                <ReactMarkdown components={mdComponents as any}>
                  {preprocessContent(bodySections.metadata)}
                </ReactMarkdown>
              </Box>
            </HiddenEmailDetails>
          </Box>
        )}

        <Box sx={{ px: { xs: 1.75, sm: 2.5 }, py: { xs: 1.75, sm: 2.25 } }}>
          {bodySections.message && (
            <Box
              sx={{
                ...emailBodySx,
                color: 'text.primary',
                fontSize: '0.96rem',
                lineHeight: 1.75,
                fontWeight: 400,
                '& p': { m: 0, mb: 1.35 },
                '& p:last-child': { mb: 0 },
                '& ul, & ol': { pl: 3, my: 1 },
                '& li': { mb: 0.45 },
                '& blockquote': { borderColor: 'grey.300', color: 'text.secondary' },
              }}
            >
              <ReactMarkdown components={mdComponents as any}>
                {preprocessContent(formatEmailMessage(bodySections.message))}
              </ReactMarkdown>
            </Box>
          )}

          {renderHiddenSignature(signatureAndFooter)}

          {threadDetails.quotedEmails.length > 0 && (
            <HiddenEmailDetails
              showLabel={showQuotedEmailsLabel}
              hideLabel={hideQuotedEmailsLabel}
            >
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, mt: 1.5 }}>
                {bodySections.message && (
                  <Divider role="separator" aria-orientation="horizontal" sx={{ borderColor: 'divider' }} />
                )}
                {threadDetails.quotedEmails.map((email, index) => {
                  const quoteSections = splitEmailBodySections(email.body);
                  return (
                    <Fragment key={`${index}-${email.header}`}>
                      {index > 0 && <Divider role="separator" aria-orientation="horizontal" />}
                      <Box sx={{ pl: 1.5, borderLeft: '2px solid', borderColor: 'divider' }}>
                        <Box sx={{ ...emailBodySx, fontSize: '0.72rem', lineHeight: 1.45, color: 'text.secondary', mb: 0.75 }}>
                          <ReactMarkdown components={mdComponents as any}>
                            {preprocessContent(email.header)}
                          </ReactMarkdown>
                        </Box>
                        {quoteSections.metadata && (
                          <Box sx={{ fontSize: '0.68rem', lineHeight: 1.4, color: 'text.secondary', mb: 0.5 }}>
                            <ReactMarkdown components={mdComponents as any}>
                              {preprocessContent(quoteSections.metadata)}
                            </ReactMarkdown>
                          </Box>
                        )}
                        {quoteSections.message && (
                          <Box sx={{ ...emailBodySx, fontSize: '0.9rem', lineHeight: 1.6, color: 'text.primary' }}>
                            <ReactMarkdown components={mdComponents as any}>
                              {preprocessContent(formatEmailMessage(quoteSections.message))}
                            </ReactMarkdown>
                          </Box>
                        )}
                        {quoteSections.signature && renderHiddenSignature(quoteSections.signature)}
                        {quoteSections.details && (
                          <Box sx={{ ...emailBodySx, mt: 0.5, fontSize: '0.68rem', lineHeight: 1.4, color: 'text.secondary' }}>
                            <ReactMarkdown components={mdComponents as any}>
                              {preprocessContent(compactEmailDetailLinks(quoteSections.details))}
                            </ReactMarkdown>
                          </Box>
                        )}
                      </Box>
                    </Fragment>
                  );
                })}
              </Box>
            </HiddenEmailDetails>
          )}
        </Box>
      </Paper>
    );
  }

  // Regular (non-email) content
  return (
    <Box sx={compactHeadings ? { ...baseSx, ...compactHeadingSx } : baseSx}>
      <ReactMarkdown components={mdComponents as any}>
        {preprocessContent(content)}
      </ReactMarkdown>
    </Box>
  );
}
