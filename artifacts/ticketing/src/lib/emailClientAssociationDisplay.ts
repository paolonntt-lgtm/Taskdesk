export type EmailClientAssociationExplanationKey =
  | 'emailClientAssociationProfileContact'
  | 'emailClientAssociationForwardingContact'
  | 'emailClientAssociationOriginalSender'
  | 'emailClientAssociationOriginalRecipient'
  | 'emailClientAssociationSenderRule'
  | 'emailClientAssociationDomainRule'
  | 'emailClientAssociationNoMatch'
  | 'emailClientAssociationNoMatchForwarded'
  | 'emailClientAssociationConflictExternal'
  | 'emailClientAssociationConflictOriginal'
  | 'emailClientAssociationConflictOriginalRecipient'
  | 'emailClientAssociationReasonUnavailable';

export function hasAssignedTicketClient(input: {
  clientId?: number | null;
  client?: { id?: number | null } | null;
}): boolean {
  return input.clientId != null || input.client?.id != null;
}

export function shouldShowInboundEmailClientSelector(input: {
  hasInboundEmailMetadata: boolean;
  clientId?: number | null;
  client?: { id?: number | null } | null;
}): boolean {
  return input.hasInboundEmailMetadata && !hasAssignedTicketClient(input);
}

export function getEmailClientAssociationExplanationKey(input: {
  reason?: string | null;
  source?: string | null;
  forwarded?: boolean | null;
  hasCurrentConflict?: boolean;
}): EmailClientAssociationExplanationKey {
  const { reason, source, forwarded, hasCurrentConflict } = input;
  if (reason === 'conflict' || hasCurrentConflict) {
    if (source === 'original_recipient') return 'emailClientAssociationConflictOriginalRecipient';
    return source === 'original_sender'
      ? 'emailClientAssociationConflictOriginal'
      : 'emailClientAssociationConflictExternal';
  }
  if (reason === 'profile_contact') {
    if (source === 'original_recipient') return 'emailClientAssociationOriginalRecipient';
    if (source === 'original_sender') return 'emailClientAssociationOriginalSender';
    return forwarded
      ? 'emailClientAssociationForwardingContact'
      : 'emailClientAssociationProfileContact';
  }
  if (reason === 'original_recipient') return 'emailClientAssociationOriginalRecipient';
  if (reason === 'original_sender') return 'emailClientAssociationOriginalSender';
  if (reason === 'sender_rule') return 'emailClientAssociationSenderRule';
  if (reason === 'domain_rule') return 'emailClientAssociationDomainRule';
  if (reason === 'no_match') {
    return forwarded
      ? 'emailClientAssociationNoMatchForwarded'
      : 'emailClientAssociationNoMatch';
  }
  return 'emailClientAssociationReasonUnavailable';
}
