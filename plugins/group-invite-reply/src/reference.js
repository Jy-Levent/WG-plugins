'use strict';

function list(value) {
  return typeof value === 'string'
    ? value.split(/[,，\r\n]+/).map(item => item.trim()).filter(Boolean)
    : [];
}

function decide(preReplyInput, settings) {
  const message = preReplyInput?.message;
  if (settings?.enabled === false || message?.platform !== 'wechat' || message.chatType !== 'group') {
    return { action: 'pass' };
  }

  const groups = list(settings?.groups);
  if (!groups.includes(message.chatId) || message.atMe || message.replyToBot
      || (Array.isArray(message.mentionedNames) && message.mentionedNames.length > 0)) {
    return { action: 'pass' };
  }

  const text = String(message.text ?? '').trim().replace(/[。！？!?]+$/u, '').trim();
  return text && list(settings?.phrases).includes(text) ? { action: 'wake' } : { action: 'pass' };
}

module.exports = { decide };
