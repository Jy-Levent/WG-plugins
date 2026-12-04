'use strict';

function list(setting) {
  return typeof setting === 'string'
    ? setting.split(/[,，\r\n]+/).map(item => item.trim()).filter(Boolean)
    : [];
}

exports.hooks = {
  'chat.pre_reply': ({ message, settings }) => {
    if (settings?.enabled === false || message?.platform !== 'wechat' || message.chatType !== 'group') {
      return { action: 'pass' };
    }

    const groups = list(settings?.groups);
    if (!groups.includes(message.chatId) || message.atMe || message.replyToBot
        || (Array.isArray(message.mentionedNames) && message.mentionedNames.length > 0)) {
      return { action: 'pass' };
    }

    const text = String(message.text ?? '').trim().replace(/[。！？!?]+$/u, '').trim();
    return { action: text && list(settings?.phrases).includes(text) ? 'wake' : 'pass' };
  },
};
