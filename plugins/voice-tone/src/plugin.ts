@external("whale_plugin", "input_size")
declare function inputSize(): i32;

@external("whale_plugin", "input_byte")
declare function inputByte(index: i32): i32;

@external("whale_plugin", "output_byte")
declare function outputByte(value: i32): void;

function pluginAbort(message: string | null, fileName: string | null, lineNumber: u32, columnNumber: u32): void {
  unreachable();
}

const TAG_RULES = "【语音音效标签（只在发语音时用）】\\n"
  + "可用标签仅限这些：[笑][轻笑][咯咯笑][哭声][抽泣][呜咽][叹气][惊呼][吸气][耳语][喊叫][停顿][清嗓][啧嘴][打哈欠][闷哼][冷笑][哼鼻子]。\\n"
  + "规则：一句最多用一个；表演型（[喊叫][耳语][冷笑]）放在整句最前面；反应型（[叹气][啧嘴][哼鼻子][轻笑][吸气]）紧贴触发词前面；不要自造其它标签（例如 [撒娇][笑眯眯][开心] 都不行）；发纯文字时完全不要带标签。";

const KEY_CAPABILITY = "\"capability\":\"";
const KEY_INPUT = "\"input\":{";
const KEY_SETTINGS = "\"settings\":{";
const KEY_SYSTEM = "\"system\":\"";
const KEY_MESSAGE = "\"message\":{";
const KEY_TEXT = "\"text\":\"";
const KEY_PRESET = "\"preset\":\"";
const KEY_ENABLED_FALSE = "\"enabled\":false";
const KEY_INJECT_RULES_FALSE = "\"injectTagRules\":false";
const CAP_PROMPT = "chat.prompt@1";
const CAP_BEFORE_SEND = "chat.before_send@1";
const RULE_MARKER = "【语音音效标签";

let fieldStart: i32 = -1;
let fieldEnd: i32 = -1;
let matchPos: i32 = -1;
let matchedTag: i32 = 0;

function minI(left: i32, right: i32): i32 {
  return left < right ? left : right;
}

function utf8Length(text: string): i32 {
  let length = 0;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code < 0x80) length += 1;
    else if (code < 0x800) length += 2;
    else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        length += 4;
        index++;
      } else {
        length += 3;
      }
    } else {
      length += 3;
    }
  }
  return length;
}

function emitString(text: string): void {
  for (let index = 0; index < text.length; index++) {
    let code = text.charCodeAt(index) as i32;
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const next = text.charCodeAt(index + 1) as i32;
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        index++;
      }
    }
    if (code < 0x80) {
      outputByte(code);
    } else if (code < 0x800) {
      outputByte(0xc0 | (code >> 6));
      outputByte(0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      outputByte(0xe0 | (code >> 12));
      outputByte(0x80 | ((code >> 6) & 0x3f));
      outputByte(0x80 | (code & 0x3f));
    } else {
      outputByte(0xf0 | (code >> 18));
      outputByte(0x80 | ((code >> 12) & 0x3f));
      outputByte(0x80 | ((code >> 6) & 0x3f));
      outputByte(0x80 | (code & 0x3f));
    }
  }
}

function matchStringAt(pos: i32, text: string): bool {
  let cursor = pos;
  for (let index = 0; index < text.length; index++) {
    let code = text.charCodeAt(index) as i32;
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const next = text.charCodeAt(index + 1) as i32;
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        index++;
      }
    }
    if (code < 0x80) {
      if (inputByte(cursor) != code) return false;
      cursor += 1;
    } else if (code < 0x800) {
      if (inputByte(cursor) != (0xc0 | (code >> 6))) return false;
      if (inputByte(cursor + 1) != (0x80 | (code & 0x3f))) return false;
      cursor += 2;
    } else if (code < 0x10000) {
      if (inputByte(cursor) != (0xe0 | (code >> 12))) return false;
      if (inputByte(cursor + 1) != (0x80 | ((code >> 6) & 0x3f))) return false;
      if (inputByte(cursor + 2) != (0x80 | (code & 0x3f))) return false;
      cursor += 3;
    } else {
      if (inputByte(cursor) != (0xf0 | (code >> 18))) return false;
      if (inputByte(cursor + 1) != (0x80 | ((code >> 12) & 0x3f))) return false;
      if (inputByte(cursor + 2) != (0x80 | ((code >> 6) & 0x3f))) return false;
      if (inputByte(cursor + 3) != (0x80 | (code & 0x3f))) return false;
      cursor += 4;
    }
  }
  return true;
}

function findRange(from: i32, to: i32, text: string): i32 {
  const limit = minI(to, inputSize());
  const length = utf8Length(text);
  if (length <= 0) return from <= limit ? from : -1;
  let pos = from < 0 ? 0 : from;
  while (pos + length <= limit) {
    if (matchStringAt(pos, text)) return pos;
    pos += 1;
  }
  return -1;
}

function hasRange(from: i32, to: i32, text: string): bool {
  return findRange(from, to, text) >= 0;
}

function stringEnd(start: i32): i32 {
  let pos = start;
  let escaped = false;
  while (pos < inputSize()) {
    const value = inputByte(pos);
    if (value < 0) return -1;
    if (escaped) {
      escaped = false;
    } else if (value == 92) {
      escaped = true;
    } else if (value == 34) {
      return pos;
    }
    pos += 1;
  }
  return -1;
}

function objectEnd(openAt: i32): i32 {
  let depth = 0;
  let inString = false;
  let escaped = false;
  let pos = openAt;
  while (pos < inputSize()) {
    const value = inputByte(pos);
    if (value < 0) return -1;
    if (inString) {
      if (escaped) escaped = false;
      else if (value == 92) escaped = true;
      else if (value == 34) inString = false;
    } else if (value == 34) {
      inString = true;
    } else if (value == 123) {
      depth += 1;
    } else if (value == 125) {
      depth -= 1;
      if (depth == 0) return pos;
    }
    pos += 1;
  }
  return -1;
}

function locateString(key: string, from: i32, to: i32): bool {
  const hit = findRange(from, to, key);
  if (hit < 0) {
    fieldStart = -1;
    fieldEnd = -1;
    return false;
  }
  fieldStart = hit + utf8Length(key);
  fieldEnd = stringEnd(fieldStart);
  return fieldEnd >= 0;
}

function rangeEquals(start: i32, end: i32, text: string): bool {
  const length = utf8Length(text);
  if (end - start != length) return false;
  return matchStringAt(start, text);
}

function capabilityIs(name: string): bool {
  const hit = findRange(0, inputSize(), KEY_CAPABILITY);
  if (hit < 0) return false;
  const start = hit + utf8Length(KEY_CAPABILITY);
  const end = stringEnd(start);
  return end >= 0 && rangeEquals(start, end, name);
}

function copyRange(start: i32, end: i32): void {
  let pos = start;
  while (pos < end) {
    const value = inputByte(pos);
    if (value < 0) return;
    outputByte(value);
    pos += 1;
  }
}

function emitSystemOutput(start: i32, end: i32): void {
  emitString("{\"system\":\"");
  if (start >= 0 && end >= start) copyRange(start, end);
  emitString("\"}");
}

function emitTextOutput(start: i32, end: i32): void {
  emitString("{\"text\":\"");
  if (start >= 0 && end >= start) copyRange(start, end);
  emitString("\"}");
}

function settingsRange(): bool {
  const hit = findRange(0, inputSize(), KEY_SETTINGS);
  if (hit < 0) return false;
  const open = hit + utf8Length(KEY_SETTINGS) - 1;
  fieldStart = open + 1;
  fieldEnd = objectEnd(open);
  return fieldEnd >= fieldStart;
}

function enabled(settingsStart: i32, settingsEnd: i32): bool {
  return findRange(settingsStart, settingsEnd, KEY_ENABLED_FALSE) < 0;
}

function injectRules(settingsStart: i32, settingsEnd: i32): bool {
  return findRange(settingsStart, settingsEnd, KEY_INJECT_RULES_FALSE) < 0;
}

function presetId(settingsStart: i32, settingsEnd: i32): i32 {
  if (!locateString(KEY_PRESET, settingsStart, settingsEnd)) return 1;
  if (rangeEquals(fieldStart, fieldEnd, "adorkable")) return 2;
  if (rangeEquals(fieldStart, fieldEnd, "normal")) return 3;
  if (rangeEquals(fieldStart, fieldEnd, "gentle")) return 4;
  if (rangeEquals(fieldStart, fieldEnd, "cold")) return 5;
  return 1;
}

function inputAndSettings(): bool {
  const inputHit = findRange(0, inputSize(), KEY_INPUT);
  if (inputHit < 0) return false;
  const inputOpen = inputHit + utf8Length(KEY_INPUT) - 1;
  const inputEnd = objectEnd(inputOpen);
  if (inputEnd < 0) return false;
  const settingsHit = findRange(inputEnd, inputSize(), KEY_SETTINGS);
  if (settingsHit < 0) return false;
  const settingsOpen = settingsHit + utf8Length(KEY_SETTINGS) - 1;
  const settingsEnd = objectEnd(settingsOpen);
  return settingsEnd >= settingsOpen;
}

function systemField(): bool {
  const inputHit = findRange(0, inputSize(), KEY_INPUT);
  if (inputHit < 0) return false;
  const from = inputHit + utf8Length(KEY_INPUT);
  return locateString(KEY_SYSTEM, from, inputSize());
}

function messageField(): bool {
  const inputHit = findRange(0, inputSize(), KEY_INPUT);
  if (inputHit < 0) return false;
  const from = inputHit + utf8Length(KEY_INPUT);
  const hit = findRange(from, inputSize(), KEY_MESSAGE);
  if (hit < 0) return false;
  const open = hit + utf8Length(KEY_MESSAGE) - 1;
  fieldStart = open + 1;
  fieldEnd = objectEnd(open);
  return fieldEnd >= fieldStart;
}

function messageTextField(): bool {
  if (!messageField()) return false;
  const messageStart = fieldStart;
  const messageEnd = fieldEnd;
  if (!locateString(KEY_TEXT, messageStart, messageEnd)) return false;
  return true;
}

function draftTextField(): bool {
  if (!messageField()) return false;
  const afterMessage = fieldEnd + 1;
  return locateString(KEY_TEXT, afterMessage, inputSize());
}

function textOnlyRequest(start: i32, end: i32): bool {
  return hasRange(start, end, "不要发语音")
    || hasRange(start, end, "不要语音")
    || hasRange(start, end, "别发语音")
    || hasRange(start, end, "别语音")
    || hasRange(start, end, "别用语音")
    || hasRange(start, end, "不用语音")
    || hasRange(start, end, "不用发语音")
    || hasRange(start, end, "不想语音")
    || hasRange(start, end, "取消语音")
    || hasRange(start, end, "关闭语音")
    || hasRange(start, end, "用文字")
    || hasRange(start, end, "只要文字")
    || hasRange(start, end, "只用文字")
    || hasRange(start, end, "文字回复")
    || hasRange(start, end, "文本回复");
}

function reportedSpeech(start: i32, end: i32): bool {
  return hasRange(start, end, "他说")
    || hasRange(start, end, "她说")
    || hasRange(start, end, "有人说")
    || hasRange(start, end, "听说")
    || hasRange(start, end, "别人说");
}

function nearVoice(from: i32, end: i32): bool {
  return hasRange(from, minI(from + 72, end), "语音");
}

function requestPhrase(start: i32, end: i32): bool {
  if (hasRange(start, end, "用语音回")
    || hasRange(start, end, "用语音说")
    || hasRange(start, end, "用语音讲")) return true;
  let pos = start;
  while (pos < end) {
    if (matchStringAt(pos, "发")
      || matchStringAt(pos, "来")
      || matchStringAt(pos, "说")
      || matchStringAt(pos, "讲")
      || matchStringAt(pos, "回复")) {
      if (nearVoice(pos + 3, end)) return true;
    }
    if (matchStringAt(pos, "语音")) {
      const after = pos + 6;
      if (hasRange(after, minI(after + 24, end), "回我")
        || hasRange(after, minI(after + 24, end), "回复")
        || hasRange(after, minI(after + 24, end), "说一句")) return true;
    }
    pos += 1;
  }
  return false;
}

function extraVoiceRequest(start: i32, end: i32): bool {
  return hasRange(start, end, "别打字")
    || hasRange(start, end, "不用打字")
    || hasRange(start, end, "不要打字")
    || hasRange(start, end, "打字太慢")
    || hasRange(start, end, "直接说")
    || hasRange(start, end, "说给我听")
    || hasRange(start, end, "说句话")
    || hasRange(start, end, "听你说")
    || hasRange(start, end, "听你的声音")
    || hasRange(start, end, "听听你的声音")
    || hasRange(start, end, "语音条")
    || hasRange(start, end, "录一段")
    || hasRange(start, end, "发段录音")
    || hasRange(start, end, "用嘴说")
    || hasRange(start, end, "说话给我听")
    || hasRange(start, end, "想听你");
}

function wantsVoice(start: i32, end: i32): bool {
  if (start < 0 || end <= start || end - start > 500) return false;
  if (textOnlyRequest(start, end) || reportedSpeech(start, end)) return false;
  return requestPhrase(start, end) || extraVoiceRequest(start, end);
}

function rule(start: i32, end: i32, trigger: string, tag: i32): bool {
  const hit = findRange(start, end, trigger);
  if (hit < 0) return false;
  matchPos = hit;
  matchedTag = tag;
  return true;
}

function matchTag(preset: i32, start: i32, end: i32): bool {
  matchPos = -1;
  matchedTag = 0;
  if (preset == 2) {
    if (rule(start, end, "哇", 6) || rule(start, end, "诶", 6) || rule(start, end, "欸", 6)
      || rule(start, end, "啊？", 6) || rule(start, end, "啊?", 6) || rule(start, end, "天哪", 6)
      || rule(start, end, "好厉害", 6) || rule(start, end, "好可爱", 6) || rule(start, end, "真的假的", 6)) return true;
    if (rule(start, end, "嘿嘿", 8) || rule(start, end, "哈哈", 8) || rule(start, end, "嘻嘻", 8)
      || rule(start, end, "笑死", 8) || rule(start, end, "好好笑", 8) || rule(start, end, "好玩", 8)) return true;
    if (rule(start, end, "呃", 9) || rule(start, end, "额", 9) || rule(start, end, "那个，", 9)
      || rule(start, end, "那个,", 9) || rule(start, end, "不是", 9) || rule(start, end, "等等", 9)
      || rule(start, end, "让我想想", 9)) return true;
    if (rule(start, end, "我我", 10) || rule(start, end, "你你", 10) || rule(start, end, "他他", 10)
      || rule(start, end, "她她", 10) || rule(start, end, "它它", 10)) return true;
    if (rule(start, end, "呜呜", 11) || rule(start, end, "QAQ", 11) || rule(start, end, "不敢了", 11)
      || rule(start, end, "别凶我", 11) || rule(start, end, "小声", 11)) return true;
    if (rule(start, end, "……", 12) || rule(start, end, "...", 12) || rule(start, end, "不知道", 12)
      || rule(start, end, "忘记了", 12)) return true;
    return rule(start, end, "好耶", 13) || rule(start, end, "太好了", 13) || rule(start, end, "真的吗", 13)
      || rule(start, end, "可以吗", 13) || rule(start, end, "要要要", 13);
  }
  if (preset == 3) {
    if (rule(start, end, "哈哈", 13) || rule(start, end, "笑死", 13)
      || rule(start, end, "好好笑", 13) || rule(start, end, "好玩", 13)) return true;
    if (rule(start, end, "无语", 5) || rule(start, end, "算了", 5)
      || rule(start, end, "行吧", 5) || rule(start, end, "懒得", 5)) return true;
    return rule(start, end, "哇！", 6) || rule(start, end, "哇!", 6) || rule(start, end, "天哪", 6)
      || rule(start, end, "真的假的", 6) || rule(start, end, "不是吧", 6);
  }
  if (preset == 4) {
    if (rule(start, end, "嘿嘿", 13) || rule(start, end, "好呀", 13) || rule(start, end, "好哦", 13)
      || rule(start, end, "嗯呢", 13) || rule(start, end, "好好笑", 13)) return true;
    if (rule(start, end, "哇", 6) || rule(start, end, "天哪", 6) || rule(start, end, "好厉害", 6)
      || rule(start, end, "好可爱", 6) || rule(start, end, "真的假的", 6)) return true;
    if (rule(start, end, "算了", 5) || rule(start, end, "没事", 5)
      || rule(start, end, "好吧", 5) || rule(start, end, "别担心", 5)) return true;
    if (rule(start, end, "呃", 9) || rule(start, end, "那个，", 9) || rule(start, end, "那个,", 9)
      || rule(start, end, "让我想想", 9) || rule(start, end, "认真说", 9)) return true;
    return rule(start, end, "悄悄", 14) || rule(start, end, "小声", 14)
      || rule(start, end, "跟你说", 14) || rule(start, end, "秘密", 14);
  }
  if (preset == 5) {
    if (rule(start, end, "无语", 5) || rule(start, end, "懒得", 5) || rule(start, end, "随便", 5)
      || rule(start, end, "哦", 5) || rule(start, end, "嗯", 5) || rule(start, end, "行吧", 5)
      || rule(start, end, "爱咋咋", 5) || rule(start, end, "就这样", 5)) return true;
    if (rule(start, end, "啧", 4) || rule(start, end, "切", 4) || rule(start, end, "得了", 4)
      || rule(start, end, "省省", 4) || rule(start, end, "别演了", 4)) return true;
    if (rule(start, end, "就这", 3) || rule(start, end, "呵", 3) || rule(start, end, "呵呵", 3)
      || rule(start, end, "无所谓", 3) || rule(start, end, "随你", 3)) return true;
    if (rule(start, end, "无聊", 15) || rule(start, end, "没意思", 15)
      || rule(start, end, "困", 15) || rule(start, end, "好累", 15)) return true;
    return rule(start, end, "嗯？", 7) || rule(start, end, "嗯?", 7) || rule(start, end, "啊？", 7)
      || rule(start, end, "啊?", 7) || rule(start, end, "什么？", 7) || rule(start, end, "什么?", 7);
  }
  if (rule(start, end, "滚", 1) || rule(start, end, "闭嘴", 1) || rule(start, end, "少废话", 1)
    || rule(start, end, "别逼我", 1) || rule(start, end, "你再说一遍", 1) || rule(start, end, "受够了", 1)
    || rule(start, end, "忍不了", 1) || rule(start, end, "滚蛋", 1) || rule(start, end, "烦不烦", 1)
    || rule(start, end, "闭嘴吧", 1) || rule(start, end, "我草", 1) || rule(start, end, "我操", 1)
    || rule(start, end, "卧槽", 1) || rule(start, end, "卧草", 1) || rule(start, end, "他妈的", 1)
    || rule(start, end, "你妈的", 1) || rule(start, end, "草泥马", 1) || rule(start, end, "nmsl", 1)
    || rule(start, end, "tmd", 1) || rule(start, end, "TMD", 1) || rule(start, end, "傻逼", 1)
    || rule(start, end, "傻比", 1) || rule(start, end, "去死", 1)) return true;
  if (rule(start, end, "气死", 2) || rule(start, end, "烦死", 2) || rule(start, end, "烦人", 2)
    || rule(start, end, "过分", 2) || rule(start, end, "凭什么", 2) || rule(start, end, "少来", 2)
    || rule(start, end, "别烦", 2) || rule(start, end, "够了", 2) || rule(start, end, "神经病", 2)
    || rule(start, end, "有病", 2) || rule(start, end, "讨厌", 2) || rule(start, end, "离谱", 2)
    || rule(start, end, "气人", 2)) return true;
  if (rule(start, end, "就这", 3) || rule(start, end, "笑死", 3) || rule(start, end, "你行你上", 3)
    || rule(start, end, "你算老几", 3) || rule(start, end, "典", 3) || rule(start, end, "急了", 3)
    || rule(start, end, "可笑", 3) || rule(start, end, "呵呵", 3) || rule(start, end, "就你", 3)
    || rule(start, end, "谁信啊", 3)) return true;
  if (rule(start, end, "啧", 4) || rule(start, end, "切", 4) || rule(start, end, "得了吧", 4)
    || rule(start, end, "省省", 4) || rule(start, end, "别演了", 4) || rule(start, end, "烦", 4)) return true;
  if (rule(start, end, "无语", 5) || rule(start, end, "懒得", 5) || rule(start, end, "随便", 5)
    || rule(start, end, "行吧", 5) || rule(start, end, "算了", 5) || rule(start, end, "爱咋咋", 5)) return true;
  if (rule(start, end, "真的假的", 6) || rule(start, end, "不是吧", 6)
    || rule(start, end, "睁眼说瞎话", 6)) return true;
  return rule(start, end, "啊？", 7) || rule(start, end, "啊?", 7) || rule(start, end, "哈？", 7)
    || rule(start, end, "哈?", 7) || rule(start, end, "你说什么", 7);
}

function emitTag(tag: i32): void {
  if (tag == 1) emitString("[喊叫]");
  else if (tag == 2) emitString("[哼鼻子]");
  else if (tag == 3) emitString("[冷笑]");
  else if (tag == 4) emitString("[啧嘴]");
  else if (tag == 5) emitString("[叹气]");
  else if (tag == 6) emitString("[吸气]");
  else if (tag == 7) emitString("[闷哼]");
  else if (tag == 8) emitString("[咯咯笑]");
  else if (tag == 9) emitString("[清嗓]");
  else if (tag == 10) emitString("[结巴]");
  else if (tag == 11) emitString("[呜咽]");
  else if (tag == 12) emitString("[停顿]");
  else if (tag == 13) emitString("[轻笑]");
  else if (tag == 14) emitString("[耳语]");
  else if (tag == 15) emitString("[打哈欠]");
}

function isBreakByte(value: i32): bool {
  return value == 32 || value == 9 || value == 44 || value == 46 || value == 33 || value == 63
    || value == 59 || value == 0x82 || value == 0x81 || value == 0x9f || value == 0x9b
    || value == 0x8c || value == 0xa6;
}

function emitTaggedText(start: i32, end: i32): void {
  emitString("{\"text\":\"");
  if (matchedTag == 1 || matchedTag == 14) {
    emitTag(matchedTag);
    outputByte(32);
    copyRange(start, end);
  } else {
    copyRange(start, matchPos);
    if (matchPos > start && !isBreakByte(inputByte(matchPos - 1))) outputByte(32);
    emitTag(matchedTag);
    outputByte(32);
    copyRange(matchPos, end);
  }
  emitString("\"}");
}

function handlePrompt(): i32 {
  if (!settingsRange()) {
    emitString("{}");
    return 0;
  }
  const settingsStart = fieldStart;
  const settingsEnd = fieldEnd;
  if (!systemField()) {
    emitString("{}");
    return 0;
  }
  const systemStart = fieldStart;
  const systemEnd = fieldEnd;
  if (!enabled(settingsStart, settingsEnd) || !injectRules(settingsStart, settingsEnd)
    || hasRange(systemStart, systemEnd, RULE_MARKER)) {
    emitSystemOutput(systemStart, systemEnd);
    return 0;
  }
  emitString("{\"system\":\"");
  copyRange(systemStart, systemEnd);
  emitString("\\n\\n");
  emitString(TAG_RULES);
  emitString("\"}");
  return 0;
}

function handleBeforeSend(): i32 {
  if (!settingsRange()) {
    emitString("{}");
    return 0;
  }
  const settingsStart = fieldStart;
  const settingsEnd = fieldEnd;
  if (!messageTextField()) {
    emitString("{}");
    return 0;
  }
  const messageStart = fieldStart;
  const messageEnd = fieldEnd;
  if (!draftTextField()) {
    emitString("{}");
    return 0;
  }
  const draftStart = fieldStart;
  const draftEnd = fieldEnd;
  if (!enabled(settingsStart, settingsEnd)
    || !wantsVoice(messageStart, messageEnd)
    || draftEnd <= draftStart
    || hasRange(draftStart, draftEnd, "[")
    || hasRange(draftStart, draftEnd, "]")) {
    emitTextOutput(draftStart, draftEnd);
    return 0;
  }
  if (!matchTag(presetId(settingsStart, settingsEnd), draftStart, draftEnd)) {
    emitTextOutput(draftStart, draftEnd);
    return 0;
  }
  emitTaggedText(draftStart, draftEnd);
  return 0;
}

export function run(): i32 {
  if (inputSize() <= 0) {
    emitString("{}");
    return 0;
  }
  if (capabilityIs(CAP_PROMPT)) return handlePrompt();
  if (capabilityIs(CAP_BEFORE_SEND)) return handleBeforeSend();
  emitString("{}");
  return 0;
}
