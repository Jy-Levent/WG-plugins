'use strict';

function list(value) {
  return String(value ?? '').split(/[,，\s]+/).filter(Boolean);
}

function decide(preReplyInput, settings) {
  const message = preReplyInput?.message;
  if (!message || message.platform !== 'wechat' || message.chatType !== 'group') {
    return { action: 'pass' };
  }
  if (!list(settings?.groups).includes(message.chatId)) {
    return { action: 'pass' };
  }
  return message.atMe === true || message.replyToBot === true
    ? { action: 'pass' }
    : { action: 'skip' };
}

module.exports = { decide };
