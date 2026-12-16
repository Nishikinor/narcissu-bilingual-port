'use strict';

const fs = require('fs');
const path = require('path');
const { AssetStore, normalizeAssetKey } = require('./nsa');
const { findGameDir, findCnScriptPath, detectScriptLanguage } = require('./locator');

const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT_DIR, 'data', 'story.json');

// Chapter metadata in recommended reading order:
// 1. Narcissu 1st -> 2. Narcissu Side 2nd -> 3. Epilogue: 7F
const CHAPTER_META = [
  // Narcissu 1st
  { id: '1-01', work: 'narc1', label: '*haeleth_image',   num: '01', jpTitle: 'プロローグ',       cnTitle: '序章',           enTitle: 'Prologue' },
  { id: '1-02', work: 'narc1', label: '*haeleth_honpen2', num: '02', jpTitle: '７Ｆ',             cnTitle: '７楼',           enTitle: 'The Seventh Floor' },
  { id: '1-03', work: 'narc1', label: '*haeleth_honpen3', num: '03', jpTitle: '銀のクーペ',       cnTitle: '银色双门轿跑',   enTitle: 'The Silver Coupé' },
  { id: '1-04', work: 'narc1', label: '*haeleth_honpen4', num: '04', jpTitle: '地図',             cnTitle: '地图',           enTitle: 'Maps' },
  { id: '1-05', work: 'narc1', label: '*haeleth_honpen5', num: '05', jpTitle: '翠の海',           cnTitle: '翡翠之海',       enTitle: 'The Emerald Sea' },
  { id: '1-06', work: 'narc1', label: '*haeleth_honpen6', num: '06', jpTitle: '国道１号線',       cnTitle: '国道１号线',     enTitle: 'Route One' },
  { id: '1-07', work: 'narc1', label: '*haeleth_honpen7', num: '07', jpTitle: 'こだま',           cnTitle: '回声',           enTitle: 'Echo' },
  { id: '1-08', work: 'narc1', label: '*haeleth_honpen8', num: '08', jpTitle: '水仙',             cnTitle: '水仙',           enTitle: 'Narcissus' },
  { id: '1-09', work: 'narc1', label: '*haeleth_honpen9', num: '09', jpTitle: '白石建設',         cnTitle: '白石建设',       enTitle: 'Shiraishi Construction' },

  // Narcissu Side 2nd
  { id: '2-01', work: 'narc2', label: '*haeleth_nar2',    num: '01', jpTitle: 'プロローグ',       cnTitle: '序章',           enTitle: 'Prologue' },
  { id: '2-02', work: 'narc2', label: '*haeleth_nar2_1',  num: '02', jpTitle: '姫子 1',           cnTitle: '姬子 1',         enTitle: 'Himeko 1' },
  { id: '2-03', work: 'narc2', label: '*haeleth_nar2_2',  num: '03', jpTitle: '姫子 2',           cnTitle: '姬子 2',         enTitle: 'Himeko 2' },
  { id: '2-04', work: 'narc2', label: '*haeleth_nar2_3',  num: '04', jpTitle: '１５回目の夏',     cnTitle: '第１５个夏天',   enTitle: '15th Summer' },
  { id: '2-05', work: 'narc2', label: '*haeleth_nar2_4',  num: '05', jpTitle: 'バニラアイス',     cnTitle: '香草冰淇淋',     enTitle: 'Vanilla Ice' },
  { id: '2-06', work: 'narc2', label: '*haeleth_nar2_5',  num: '06', jpTitle: 'コロッケ',         cnTitle: '可乐饼',         enTitle: 'Croquettes' },
  { id: '2-07', work: 'narc2', label: '*haeleth_nar2_6',  num: '07', jpTitle: 'おしおき',         cnTitle: '惩罚',           enTitle: 'Punishment' },
  { id: '2-08', work: 'narc2', label: '*haeleth_nar2_7',  num: '08', jpTitle: 'ピンクのマニキュア', cnTitle: '粉色指甲油',   enTitle: 'Pink Nail Varnish' },
  { id: '2-09', work: 'narc2', label: '*haeleth_nar2_8',  num: '09', jpTitle: 'カトリック',       cnTitle: '天主教',         enTitle: 'Catholic' },
  { id: '2-10', work: 'narc2', label: '*haeleth_nar2_9',  num: '10', jpTitle: 'パインの木',       cnTitle: '凤梨树',         enTitle: 'Pineapple Tree' },
  { id: '2-11', work: 'narc2', label: '*haeleth_nar2_10', num: '11', jpTitle: 'ヴィンテージワイン', cnTitle: '陈年葡萄酒',   enTitle: 'Vintage Wine' },
  { id: '2-12', work: 'narc2', label: '*haeleth_nar2_11', num: '12', jpTitle: 'ネロとアロア',     cnTitle: '尼洛与阿洛伊斯', enTitle: 'Nello and Alois' },
  { id: '2-13', work: 'narc2', label: '*haeleth_nar2_12', num: '13', jpTitle: '優しさ',           cnTitle: '温柔',           enTitle: 'Kindness' },
  { id: '2-14', work: 'narc2', label: '*haeleth_nar2_13', num: '14', jpTitle: 'タブー',           cnTitle: '禁忌',           enTitle: 'Taboo' },
  { id: '2-15', work: 'narc2', label: '*haeleth_nar2_14', num: '15', jpTitle: '半分の祈り',       cnTitle: '一半的祈祷',     enTitle: 'Half a Prayer' },
  { id: '2-16', work: 'narc2', label: '*haeleth_nar2_15', num: '16', jpTitle: 'ロードスター',     cnTitle: '敞篷跑车',       enTitle: 'Roadster' },
  { id: '2-17', work: 'narc2', label: '*haeleth_nar2_16', num: '17', jpTitle: '空',               cnTitle: '天空',           enTitle: 'Sky' },
  { id: '2-18', work: 'narc2', label: '*haeleth_nar2_17', num: '18', jpTitle: '誰の為に',         cnTitle: '为了谁',         enTitle: 'For Whom' },
  { id: '2-19', work: 'narc2', label: '*haeleth_nar2_18', num: '19', jpTitle: '魔法',             cnTitle: '魔法',           enTitle: 'Magic' },

  // Epilogue
  { id: '3-01', work: 'epilogue', label: '*haeleth_epilogue', num: 'EP', jpTitle: 'エピローグ：７Ｆ', cnTitle: '终章：７楼', enTitle: 'Epilogue: The Seventh' },
];

const LABEL_SET = new Set(CHAPTER_META.map(c => c.label));

// Exact speaker lookup by voice folder/channel
function inferSpeaker(ch, assetPath) {
  const p = assetPath.toLowerCase();
  if (p.includes('setsumi') || p.includes('setu') || p.includes('/0/') || ch === 0) return 'setsumi';
  if (p.includes('hime') || p.includes('/1/') || ch === 1) return 'himeko';
  if (p.includes('yuka') || p.includes('/2/') || ch === 2) return 'yuka';
  if (p.includes('chihiro') || p.includes('/3/') || ch === 3) return 'chihiro';
  if (p.includes('girl') || p.includes('onnanoko') || p.includes('mama') || p.includes('obasan') || p.includes('/4/') || ch === 4) return 'other';
  return null;
}

// Ponscripter effect codes (from 0.utf lines 24-28):
// 1 = instant cut
// 2 = effect 2,6,500 (500ms smooth curtain/fade)
// 3 = effect 3,10,600 (600ms fade)
// 4 = effect 4,13,3000 (3000ms dissolve)
// 5 = effect 5,10,1000 (1000ms fade)
// 10,<ms> = explicit crossfade duration
function parseBgEffect(effStr) {
  const s = (effStr || '').replace(/;.*$/, '').trim();
  const parts = s.split(',').map(x => parseInt(x.trim(), 10));
  const code = parts[0];
  if (code === 1) return { dur: 0, effect: 'cut' };
  if (code === 2) return { dur: 500, effect: 'curtain' };
  if (code === 3) return { dur: 600, effect: 'fade' };
  if (code === 4) return { dur: 3000, effect: 'fade' };
  if (code === 5) return { dur: 1000, effect: 'fade' };
  if (code === 6) return { dur: 500, effect: 'fade' };
  if (code === 10) return { dur: Number.isFinite(parts[1]) ? parts[1] : 1000, effect: 'fade' };
  return { dur: 600, effect: 'fade' };
}

function cleanTextLine(raw) {
  let s = raw.trim();
  // Remove Ponscripter font tag & leading caret & trailing backslash/caret
  s = s.replace(/~c\d+~/g, '');
  s = s.replace(/^\^/, '');
  // Convert inline click-pause ^@^ or @ into subtle beat marker (removed for display, kept in timing)
  s = s.replace(/\^@\^/g, '\u2060'); // word-joiner marks subtle beat without breaking Yomitan selection
  s = s.replace(/[\^\\]+$/, '');
  s = s.replace(/@$/g, '');
  s = s.replace(/@/g, '\u2060');
  // Fix known corrupted PUA byte in cn_0.utf L25103
  s = s.replace(/怠\uE5A2/g, '。');
  return s.trim();
}

function parseScript(filePath) {
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  const chapters = new Map();
  let cur = null;
  let inRange = false;
  let pendingText = [];
  let pendingCentre = false;
  let windowMode = 'main';
  let activeVoice = null;

  const flushText = () => {
    if (pendingText.length > 0 && cur) {
      const joined = pendingText.join('\n').trim();
      if (joined.length > 0) {
        cur.items.push({
          t: 'say',
          text: joined,
          centre: pendingCentre || windowMode === 'caption',
          voice: activeVoice ? activeVoice.src : null,
          speaker: activeVoice ? activeVoice.speaker : null,
        });
      }
      pendingText = [];
      pendingCentre = false;
      activeVoice = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();

    if (t === '*haeleth_nar2') inRange = true;
    if (t === '*agilis_epilogue') break;
    if (!inRange) continue;

    // Stop capturing inside mini-title menu labels between Narc2 and Narc1
    if (t === '*haeleth_mini_title' || t === '*haeleth_mini_title2') {
      flushText();
      cur = null;
      continue;
    }

    if (LABEL_SET.has(t)) {
      flushText();
      cur = { label: t, items: [] };
      chapters.set(t, cur);
      windowMode = 'main';
      activeVoice = null;
      continue;
    }

    if (!cur) continue;
    if (!t || t.startsWith(';') || t.startsWith('*')) continue;

    if (t.startsWith('h_centreline')) {
      pendingCentre = true;
      continue;
    }

    // Special: handle cn_0.utf L25103 where corrupted byte ate the trailing '\'
    if (t.includes('无人可见的单调场景')) {
      pendingText.push('无人可见的单调场景。');
      flushText();
      continue;
    }

    // Command detection
    const mBg = t.match(/^bg\s+("([^"]+)"|black|white)\s*,(.*)$/i);
    if (mBg) {
      flushText();
      const target = mBg[2] ? normalizeAssetKey(mBg[2]) : mBg[1].toLowerCase();
      const { dur, effect } = parseBgEffect(mBg[3]);
      cur.items.push({ t: 'bg', src: target, dur, effect, anchor: 'bg:' + target });
      continue;
    }

    const mMono = t.match(/^monocro\s+([^\s;]+)/i);
    if (mMono) {
      flushText();
      const val = mMono[1].toLowerCase();
      cur.items.push({ t: 'monocro', color: val === 'off' ? null : val });
      continue;
    }

    const mMp3Loop = t.match(/^mp3loop\s+"([^"]+)"/i);
    if (mMp3Loop) {
      flushText();
      const src = normalizeAssetKey(mMp3Loop[1]);
      cur.items.push({ t: 'bgm', src, loop: true, anchor: 'bgm:mp3loop' });
      continue;
    }

    const mMp3 = t.match(/^mp3\s+"([^"]+)"/i);
    if (mMp3) {
      flushText();
      const src = normalizeAssetKey(mMp3[1]);
      cur.items.push({ t: 'bgm', src, loop: false, anchor: 'bgm:mp3' });
      continue;
    }

    const mFade = t.match(/^mp3fadeout\s+(\d+)/i);
    if (mFade) {
      flushText();
      cur.items.push({ t: 'bgm_fade', dur: parseInt(mFade[1], 10), anchor: 'bgm:mp3fadeout' });
      continue;
    }

    if (/^stop\b/i.test(t)) {
      flushText();
      cur.items.push({ t: 'bgm_stop', anchor: 'bgm:stop' });
      continue;
    }

    const mDwLoop = t.match(/^dwaveloop\s+(\d+)\s*,\s*"([^"]+)"/i);
    if (mDwLoop) {
      flushText();
      const ch = parseInt(mDwLoop[1], 10);
      const src = normalizeAssetKey(mDwLoop[2]);
      cur.items.push({ t: 'sfx', ch, src, loop: true, anchor: `dw:${ch}:${src}` });
      continue;
    }

    const mDw = t.match(/^dwave\s+(\d+)\s*,\s*"([^"]+)"/i);
    if (mDw) {
      flushText();
      const ch = parseInt(mDw[1], 10);
      const src = normalizeAssetKey(mDw[2]);
      // Determine whether this is voice or SFX (matching 0.utf *dwave + rare ch5/w, ch6/w2 voice lines)
      const isVoice = ch < 5 || src.startsWith('w/') || src.startsWith('w2/') || src.startsWith('wn/');
      if (isVoice) {
        const speaker = inferSpeaker(ch, src);
        activeVoice = { ch, src, speaker };
        cur.items.push({ t: 'voice', ch, src, speaker, anchor: `dw:${ch}:${src}` });
      } else {
        cur.items.push({ t: 'sfx', ch, src, loop: false, anchor: `dw:${ch}:${src}` });
      }
      continue;
    }

    const mDwStop = t.match(/^dwavestop\s+(\d+)/i);
    if (mDwStop) {
      flushText();
      const ch = parseInt(mDwStop[1], 10);
      if (ch < 5) {
        cur.items.push({ t: 'voice_stop', ch });
      } else {
        cur.items.push({ t: 'sfx_stop', ch });
      }
      continue;
    }

    const mWait = t.match(/^(?:wait\s+|!w)(\d+)/i);
    if (mWait) {
      flushText();
      cur.items.push({ t: 'wait', dur: parseInt(mWait[1], 10) });
      continue;
    }

    const mSpeed = t.match(/^!s(\d+|d)\b/i);
    if (mSpeed) {
      flushText();
      const ms = mSpeed[1].toLowerCase() === 'd' ? 36 : parseInt(mSpeed[1], 10);
      cur.items.push({ t: 'speed', ms });
      continue;
    }

    const mWin = t.match(/^h_usewindow\s+"([^"]+)"/i);
    if (mWin) {
      flushText();
      windowMode = mWin[1].toLowerCase();
      cur.items.push({ t: 'window', mode: windowMode });
      continue;
    }

    const mMpeg = t.match(/^mpegplay\s+"([^"]+)"/i);
    if (mMpeg) {
      flushText();
      cur.items.push({ t: 'video', src: 'nar01.mp4' });
      continue;
    }

    // Ignore engine/control boilerplate commands
    if (/^(mov|movz|lsp|lsph|csp|if|goto|gosub|tablegoto|tablegoto1|erasetextwindow|print|vsp|cell|cellcheckspbtn|btndef|btnwait|click|steamsetachieve|sub|add|mul|jumpb|~|amsp|exbtn)\b/i.test(t)) {
      flushText();
      continue;
    }

    // Dialogue / narration text line!
    const endsSlash = t.endsWith('\\');
    const cleaned = cleanTextLine(t);
    if (cleaned.length > 0) {
      pendingText.push(cleaned);
    }
    if (endsSlash) {
      flushText();
    }
  }
  flushText();
  return chapters;
}

// Exact translations for the 11 lines missing/leaked in the 2015 KFC Steam patch
const JP_TO_CN_FALLBACK = new Map([
  ['「だ、だから…そんなこと言わないでよっ」', '「所、所以说……别讲那种话啊！」'],
  ['チン、', '叮，'],
  ['「うぅ、ひ、ひっく、ぐす…」', '「呜呜、呃、抽噎、呜……」'],
  ['「え？…あ、うん」', '「诶？……啊，嗯。」'],
  ['突然の問いに、かろうじて答える。', '面对这突如其来的问题，我勉强作出了回答。'],
  ['否定された。予想していない回答だった。', '被否定了。这是完全出乎意料的回答。'],
  ['「…なんのこと？」', '「……什么事？」'],
  ['…最後には…笑うことが出来るのだろうか…', '……到了最后……究竟能不能露出笑容呢……'],
  ['…残す者には……笑ってあげて…', '……对被留下来的人……请报以微笑吧……'],
  ['「…眩しかった日のこと、そんな冬の日こと…」', '「……关于那段耀眼的日子，关于那个冬日的故事……」'],
  ['「…予感していたのかも知れない…」', '「……或许，我早就有过预感了吧……」'],
]);

// High-confidence typo & obvious mistranslation fixes in KFC 2nd/Epilogue
const CN_POLISH_FIXES = [
  ['这里是又白又后无机质的地方。', '这里是又白又无机质的地方。'],
  ['好象什么也没看见一样，继续他们的工作。', '好像什么也没看见一样，继续她们的工作。'],
  ['四周的景色已从街景转变为一遍绿意的时候', '四周的景色已从街景转变为一片绿意的时候'],
  ['连气息也化酌此同样洁白的雾汽。', '连气息也化作了同样洁白的雾汽。'],
  ['寂寞的，无比沉重的表情。', '寂寞的，却又不知为何透着几分平静的表情。'],
  ['不知道该看什么的我。', '我只是漫无目的地望着屏幕。'],
  ['如何？Ｏｐｅｎ也不错吧？', '怎么样？敞篷的感觉也不错吧？'],
];

function polishCn(text) {
  let s = text;
  for (const [bad, good] of CN_POLISH_FIXES) {
    if (s.includes(bad)) s = s.split(bad).join(good);
  }
  return s;
}

// Exact page-level overrides for the 21 mismatched anchor blocks across all 29 chapters
// Key format: `${label}#${jpFirstLineSnippet}` -> exact array of CN strings matching JP pages in that block
const BLOCK_OVERRIDES = {
  // *haeleth_nar2 block 15 (JP=3, CN=4): merge CN[0]+CN[1]
  '*haeleth_nar2|大きなテレビと、ソファに長椅子': [
    '大屏幕的电视机和几张沙发。窗边摆放着几朵花。',
    '花瓶里的是迷你向日葵，有着夏天的感觉。\n盆栽种植的是非洲菊，正鲜艳无比地开着。',
    '…这些都是我曾经见过的东西。',
  ],
  // *haeleth_nar2 block 21 (JP=7, CN=8): fix swapped first two lines & merge last two
  '*haeleth_nar2|返事をする訳でもないのに': [
    '明明我没有回她的话，她却自顾自地继续说着。',
    '『…首先，７楼这个地方…』',
    '…没有第４次。\n第３次暂时出院的时候，就做好心理准备吧。',
    '假如想逃走的话，不要到Ａ车站去，而要到Ｂ车站去。',
    '什么也不要吃…那样对家人的负担来说最少。',
    '说着类似这样的内容。以及许多让人感到沉重的话。',
    '或许，这就是在７楼的住客们之间…在即将面对死亡的人们之间，积年累月流传下来的经验吧。',
  ],
  // *haeleth_nar2_1 block 186 & 187: CN put 「咕噜咕噜…呼～」 after the dwave instead of before
  '*haeleth_nar2_1|プシュ、': [
    '啵咻，',
    '「咕噜咕噜…呼～」',
  ],
  '*haeleth_nar2_1|まるでお風呂上りのように': [
    '像是刚洗完澡一样，\n插着腰一口气喝完罐装咖啡的优花。',
    '总是穿着荷叶边装扮在周围人面前装模作样，可这才是优花的本性。',
    '然后我们手里拿着罐装咖啡，朝眼前的沙滩走去。',
  ],
  // *haeleth_nar2_3 block 103 (JP=5, CN=4)
  '*haeleth_nar2_3|「手っ取り早く言えば、死亡確定者': [
    '「简单来说的话，就是死亡确定者呢。」',
    '原本只是听说过传闻的事，就这样被７楼的人当面干脆地说破了。',
    '能用如此开朗愉快的口吻说出“死”这个字的姐姐。至少我是无法理解的。',
    '偏偏她的语气又那么明快，反而让我更加不知该如何回应。',
    '…这个人，到底在想些什么呢…',
  ],
  // *haeleth_nar2_4 block 192 (JP=7, CN=6)
  '*haeleth_nar2_4|…別に、': [
    '…倒也不是在撒谎。',
    '可是…我说不出口对方是７楼的人。\n为什么会这么想，严格来说我自己也不明白原因。',
    '住在７楼并不是姬子小姐的错。也不是任何人的错。这一点我明白。',
    '因为我自己也是在类似的处境里，看着熟人不知不觉从身边消失，所以才更能体会。',
    '…大概是不想让家人担心的心情吧…',
    '妈妈大概以为对方只是普通的住院病人，或者以为是护士之类的吧。',
    '但是…我却怎么也没办法去否定这件事。',
  ],
  // *haeleth_nar2_13 block 16 & 17: CN placed narration after prayer line
  '*haeleth_nar2_13|「ええ、いいですよ」': [
    '「嗯，可以的喔。」',
    '刚一回答，她便静静地合上双手，',
    '然后献上了祈祷，又低声诵念了几句祷词。',
  ],
  '*haeleth_nar2_13|「…わたしたちを、こころみに': [
    '「…不要让我们陷于试探…」',
  ],
  // *haeleth_nar2_16 block 70 (JP=5, CN=6): merge CN[4]+CN[5]
  '*haeleth_nar2_16|「さあ、どうしようかしら…」': [
    '「那么，怎么做才好呢…」',
    '手里拿着可乐饼，含糊地回答着的姬子小姐。',
    '的确到这里为止都能开车上来，按停车场招牌所写，这里海拔已经达到２４００米了。',
    '不过，从这里往前就只剩下登山道了。',
    '就算不打算登上山顶，我也觉得身为７楼住客的姬子小姐不可能爬得上去。\n…可如果她还是坚持要往前走，我该阻止她吗…',
  ],
  // *haeleth_nar2_16 block 213 (JP=5, CN=6): merge CN[4]+CN[5]
  '*haeleth_nar2_16|「あ、あんまり大丈夫じゃないわね」': [
    '「啊，勉勉强强还行吧。」',
    '正如她所说，她的喘息非常剧烈。',
    '虽然在商店买到的饮料和食物都是由我拿着的…',
    '或许是理所当然的，姬子小姐终究是７楼的病人。',
    '无论看起来多么有精神、哪怕没坐轮椅，那也只是因为还年轻、病情进展快罢了。\n就算什么都不做，死亡也正在步步逼近。',
  ],
  // *haeleth_honpen2 block 24 (JP=8, CN=9): merge CN[6]+CN[7]
  '*haeleth_honpen2|「…ここに来るの」': [
    '「…是第２次来到这里了。」',
    '接着，她告诉了我。',
    '在７楼这个地方，\n第一次住院就一直待到去世的情况，几乎是不存在的。',
    '尽管无法医治的结果不会变，\n但状态稍好一些的时候，还是会先放病人回一次家。',
    '不过，过段时间病情恶化，就又要再次回到这里来。',
    '…就是在这样的来来回回中，终有一天死去。',
    '只不过是终结于家中还是７楼的区别罢了，\n最终一定会在其中一处死去。据说没有谁能够逃脱。',
    '她所说的第２次来到这里，\n就是这个意思。',
  ],
  // *haeleth_honpen3 block 65 (JP=4, CN=3)
  '*haeleth_honpen3|談話室の前。': [
    '休闲室前。',
    '接下来映入眼帘的，\n是和往常一样正看着电视的她。',
    '她坐在简陋的折叠椅上，\n今天也百无聊赖地望着电视画面。',
    '对着那道一如既往的背影，我出声搭了话。',
  ],
  // *haeleth_honpen3 block 108 (JP=6, CN=5)
  '*haeleth_honpen3|「…どうかした？」': [
    '「…怎么了？」',
    '「哦，没什么…」',
    '…算了。\n这种事从一开始就该预料到的。',
    '原本这也不是什么经过周密计划才采取的行动。',
    '比起这些，我现在只想动起来，不想停在原地。',
    '于是，我再次发动了汽车。',
  ],
  // *haeleth_honpen3 block 110 (JP=5, CN=4)
  '*haeleth_honpen3|暮れ始めた空の下': [
    '在渐渐暗下来的天空下，银色的双门轿跑再次驶动。',
    '「对了，你肚子不饿吗？」',
    '我一边开车，一边向身旁的她问道。\n仔细一想，从早上到现在什么都还没吃过。',
    '当然，考虑到手头的钱，也没办法吃什么好的。',
    '「先随便找家便利店停一下吧？」',
  ],
  // *haeleth_honpen4 block 79 (JP=6, CN=5)
  '*haeleth_honpen4|「……………」': [
    '「……………」',
    '当然了，这种程度的常识或许瞎蒙也能猜到。',
    '可是，之前她对道路也同样非常熟悉。',
    '心里一直惦记着这件事的我，\n从储物格里翻出了车检证。',
    '接着，我一边看着车检证一边试探着问她。',
    '「喂，这辆车的型号，你肯定也知道吧？」',
  ],
  // *haeleth_honpen4 block 125 (JP=6, CN=7): merge CN[2]+CN[3]
  '*haeleth_honpen4|「ふう～…」': [
    '「呼～…」',
    '放下心来之后，我长长地叹了口气。',
    '…真可惜。刚才那一幕就在眼前。',
    '虽然在最后一步功亏一篑，但多加小心的话，下一次说不定就能成功。',
    '没能搬动那一箱筹码，\n大概也是因为很久没搬过重物才失败的吧。',
    '如果一开始就做好心理准备去搬，说不定就能顺利得手了啊…',
  ],
  // *haeleth_honpen5 block 50 & 51: CN moved the towel narration line into block 51
  '*haeleth_honpen5|「ねえ…」': [
    '「那个…」',
    '她手里拿着湿毛巾，正要脱下衣服，低声嘟囔道。',
    '「怎么了？」',
  ],
  '*haeleth_honpen5|「…見ないでよ」': [
    '「…别看啊。」',
    '「啊，抱歉…我忘了。」',
    '她露出有些为难、又带着点羞涩的神情。\n我还是第一次见到她露出这样的表情。',
  ],
  // *haeleth_honpen8 block 46 (JP=5, CN=6): merge CN[4]+CN[5]
  '*haeleth_honpen8|「…うん」': [
    '「…嗯。」',
    '呈现在眼前的，是数不清的水仙。',
    '夜露在朝阳的照耀下闪烁，更衬得白色花丛晶莹剔透。\n宛如一条一路铺向大海的绒毯。',
    '我们就在这片花海之中交谈着。\n呼出的气息也同样化作了洁白的雾气。',
    '…那一天，从无聊的电视画面里映出的花朵一路走到这里。\n原本毫无目的的我们，竟然真的走到了这里。',
  ],
  // *haeleth_honpen8 block 135 (JP=2, CN=3)
  '*haeleth_honpen8|「やっぱり無理だったと': [
    '「我只能冷眼旁观着自己，想着果然还是不行啊…」',
    '「…你……」',
  ],
};

function findOverride(label, jTexts) {
  if (!jTexts.length) return null;
  const first = jTexts[0].text.replace(/\u2060/g, '');
  for (const [k, arr] of Object.entries(BLOCK_OVERRIDES)) {
    const [oLabel, prefix] = k.split('|');
    if (oLabel === label && first.startsWith(prefix) && arr.length === jTexts.length) {
      return arr;
    }
  }
  return null;
}

function alignChapter(jpChap, cnChap) {
  const jItems = jpChap.items;
  const cItems = cnChap ? cnChap.items : [];

  const jAnchors = [];
  jItems.forEach((item, idx) => { if (item.anchor) jAnchors.push({ idx, key: item.anchor }); });
  const cAnchors = [];
  cItems.forEach((item, idx) => { if (item.anchor) cAnchors.push({ idx, key: item.anchor }); });

  // LCS DP on anchors
  const n = jAnchors.length, m = cAnchors.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (jAnchors[i].key === cAnchors[j].key) dp[i][j] = 1 + dp[i + 1][j + 1];
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const pairs = [{ ji: -1, ci: -1 }];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (jAnchors[i].key === cAnchors[j].key) {
      pairs.push({ ji: jAnchors[i].idx, ci: cAnchors[j].idx });
      i++; j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  pairs.push({ ji: jItems.length, ci: cItems.length });

  const cnMap = new Map(); // jpItemIndex -> cnText
  let exactBlocks = 0, overriddenBlocks = 0, fallbackBlocks = 0;

  for (let p = 0; p < pairs.length - 1; p++) {
    const jSays = [];
    for (let k = pairs[p].ji + 1; k < pairs[p + 1].ji; k++) {
      if (jItems[k].t === 'say') jSays.push({ idx: k, text: jItems[k].text });
    }
    const cSays = [];
    for (let k = pairs[p].ci + 1; k < pairs[p + 1].ci; k++) {
      if (cItems[k].t === 'say') cSays.push({ idx: k, text: cItems[k].text });
    }
    if (jSays.length === 0) continue;

    const ov = findOverride(jpChap.label, jSays);
    if (ov) {
      overriddenBlocks++;
      jSays.forEach((js, idx) => cnMap.set(js.idx, ov[idx]));
      continue;
    }

    if (jSays.length === cSays.length) {
      exactBlocks++;
      jSays.forEach((js, idx) => cnMap.set(js.idx, cSays[idx].text));
    } else {
      fallbackBlocks++;
      // Graceful fallback (should be 0 after overrides!)
      jSays.forEach((js, idx) => {
        const cleanJp = js.text.replace(/\u2060/g, '');
        if (JP_TO_CN_FALLBACK.has(cleanJp)) {
          cnMap.set(js.idx, JP_TO_CN_FALLBACK.get(cleanJp));
        } else if (idx < cSays.length) {
          cnMap.set(js.idx, cSays[idx].text);
        } else {
          cnMap.set(js.idx, js.text);
        }
      });
    }
  }

  // Emit clean events
  const events = [];
  for (let idx = 0; idx < jItems.length; idx++) {
    const item = jItems[idx];
    if (item.t === 'say') {
      const jpRaw = item.text;
      const jpPlain = jpRaw.replace(/\u2060/g, '');
      let cnRaw = cnMap.get(idx) || '';

      // Replace any untranslated JP leak in CN with our exact translation
      const cnPlain = cnRaw.replace(/\u2060/g, '');
      if (JP_TO_CN_FALLBACK.has(jpPlain) && (!cnPlain || /[\u3040-\u30FF]/.test(cnPlain))) {
        cnRaw = JP_TO_CN_FALLBACK.get(jpPlain);
      } else if (JP_TO_CN_FALLBACK.has(cnPlain)) {
        cnRaw = JP_TO_CN_FALLBACK.get(cnPlain);
      }

      cnRaw = polishCn(cnRaw);

      events.push({
        t: 'say',
        jp: jpRaw,
        cn: cnRaw,
        centre: !!item.centre,
        voice: item.voice || null,
        speaker: item.speaker || null,
      });
    } else {
      const clean = { ...item };
      delete clean.anchor;
      events.push(clean);
    }
  }

  return { events, stats: { exactBlocks, overriddenBlocks, fallbackBlocks } };
}

function compileSingleLanguage(chap, lang) {
  const events = [];
  for (const item of chap.items) {
    if (item.t === 'say') {
      let text = item.text;
      if (lang === 'cn') {
        const plain = text.replace(/\u2060/g, '');
        if (JP_TO_CN_FALLBACK.has(plain)) text = JP_TO_CN_FALLBACK.get(plain);
        text = polishCn(text);
        events.push({
          t: 'say',
          jp: '',
          cn: text,
          centre: !!item.centre,
          voice: item.voice || null,
          speaker: item.speaker || null,
        });
      } else {
        events.push({
          t: 'say',
          jp: text,
          cn: '',
          centre: !!item.centre,
          voice: item.voice || null,
          speaker: item.speaker || null,
        });
      }
    } else {
      const clean = { ...item };
      delete clean.anchor;
      events.push(clean);
    }
  }
  return events;
}

function getSourceFingerprint(gameDir, cnPath) {
  const jpStat = fs.statSync(path.join(gameDir, '0.utf'));
  const cnStat = cnPath && fs.existsSync(cnPath) ? fs.statSync(cnPath) : null;
  return `${path.resolve(gameDir)}|${jpStat.size}:${jpStat.mtimeMs}|${cnPath || ''}|${cnStat ? `${cnStat.size}:${cnStat.mtimeMs}` : 'none'}`;
}

function compile(gameDir, cnScriptPath) {
  const resolvedGameDir = gameDir || findGameDir(ROOT_DIR);
  if (!resolvedGameDir) {
    throw new Error('Could not locate Steam Narcissu 1st & 2nd directory (missing arc.nsa / 0.utf).');
  }
  const primaryPath = path.join(resolvedGameDir, '0.utf');
  if (!fs.existsSync(primaryPath)) {
    throw new Error(`0.utf not found at ${primaryPath}`);
  }

  const primaryLang = detectScriptLanguage(primaryPath);
  const resolvedCnPath = cnScriptPath !== undefined ? cnScriptPath : findCnScriptPath(ROOT_DIR, resolvedGameDir);

  // Determine available modes:
  // 1. Primary is JP + cn_0.utf present -> ['bilingual', 'cn', 'jp']
  // 2. Primary is already patched CN -> ['cn']
  // 3. Primary is JP, no cn_0.utf -> ['jp']
  let modesAvailable = ['jp'];
  let useBilingual = false;
  if (primaryLang === 'cn') {
    modesAvailable = ['cn'];
  } else if (resolvedCnPath && fs.existsSync(resolvedCnPath)) {
    modesAvailable = ['bilingual', 'cn', 'jp'];
    useBilingual = true;
  }

  const store = new AssetStore(resolvedGameDir);
  const primaryChapters = parseScript(primaryPath);
  const cnChapters = useBilingual ? parseScript(resolvedCnPath) : null;

  const compiledChapters = [];
  let totalSays = 0;
  let cnKanaLeaks = 0;
  let cnPuaLeaks = 0;
  let missingAssets = new Set();
  let totalFallbackBlocks = 0;

  for (const meta of CHAPTER_META) {
    const pChap = primaryChapters.get(meta.label);
    if (!pChap) {
      throw new Error(`Missing chapter ${meta.label} in ${primaryPath}`);
    }

    let events;
    if (useBilingual) {
      const cChap = cnChapters.get(meta.label);
      const res = alignChapter(pChap, cChap);
      events = res.events;
      totalFallbackBlocks += res.stats.fallbackBlocks;
    } else {
      events = compileSingleLanguage(pChap, primaryLang === 'cn' ? 'cn' : 'jp');
    }

    let sayCount = 0;
    for (const ev of events) {
      if (ev.t === 'say') {
        if (ev.voice && !store.has(ev.voice)) ev.voice = null;
        sayCount++;
        totalSays++;
        if (ev.cn && /[\u3040-\u30FF]/.test(ev.cn)) {
          cnKanaLeaks++;
        }
        if (ev.cn && /[\uE000-\uF8FF\uFFFD]/.test(ev.cn)) {
          cnPuaLeaks++;
        }
      } else if (ev.t === 'bg' && ev.src !== 'black' && ev.src !== 'white') {
        if (ev.src === 'tr/h010a.jpg' && !store.has(ev.src) && store.has('tr/h010.jpg')) {
          ev.src = 'tr/h010.jpg';
        }
        if (!store.has(ev.src)) missingAssets.add(ev.src);
      } else if ((ev.t === 'bgm' || ev.t === 'voice' || ev.t === 'sfx') && ev.src) {
        if (!store.has(ev.src)) {
          if (ev.t === 'voice') {
            ev.src = null;
          } else {
            missingAssets.add(ev.src);
          }
        }
      }
    }

    compiledChapters.push({
      ...meta,
      sayCount,
      events,
    });
  }

  store.close();

  const output = {
    version: 2,
    compiledAt: new Date().toISOString(),
    fingerprint: getSourceFingerprint(resolvedGameDir, useBilingual ? resolvedCnPath : null),
    modesAvailable,
    primaryLang,
    works: [
      {
        id: 'narc1',
        titleJp: 'ナルキッソス',
        titleCn: '水仙 1st',
        titleEn: 'Narcissu 1st',
        subtitleCn: '冬日里的七楼与银色双门轿跑 — 推荐首玩（约 2 小时）',
        subtitleJp: '冬の７Ｆと銀のクーペ',
      },
      {
        id: 'narc2',
        titleJp: 'ナルキッソス -SIDE 2nd-',
        titleCn: '水仙 Side 2nd',
        titleEn: 'Narcissu Side 2nd',
        subtitleCn: '夏日与姬子的记忆，七楼规则的起点',
        subtitleJp: '夏の記憶、７Ｆの始まり',
      },
      {
        id: 'epilogue',
        titleJp: 'エピローグ：７Ｆ',
        titleCn: '终章：７楼',
        titleEn: 'Epilogue: The Seventh',
        subtitleCn: '水仙故事的最终回响',
        subtitleJp: '物語の余韻',
      },
    ],
    chapters: compiledChapters,
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(output), 'utf8');
  const mb = (fs.statSync(OUTPUT_PATH).size / (1024 * 1024)).toFixed(2);

  console.log(`Compiled story.json (${mb} MB) | modes=[${modesAvailable.join(',')}] | says=${totalSays} | missing=${missingAssets.size}`);
  return output;
}

if (require.main === module) {
  compile();
}

module.exports = { compile, getSourceFingerprint };
