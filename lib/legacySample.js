// Original project copy, see content/SOURCES.md. Kept only for interpreting
// sample-2026-10-11-v1 storage after replacement of the runtime deck.
// Stable assignments include the two A01 durable mappings. Never renumber.
const LEGACY_VERSION = 'sample-2026-10-11-v1'

const cards = [
  {
    cardId: 'durable-1', wordId: 'w1', senseId: 's1', contextId: 'c1', exampleId: 'e1',
    word: 'durable', legacyKind: 'zhDefinition', sentence: 'The durable boots lasted through many winters.',
    options: ['脆弱的', '耐用的', '匆忙的', '罕见的'], answerIndex: 1
  },
  {
    cardId: 'subtle-1', wordId: 'w3', senseId: 's4', contextId: 'c4', exampleId: 'e4',
    word: 'subtle', legacyKind: 'zhDefinition', sentence: 'A subtle change in his voice showed that he was upset.',
    options: ['明显的', '细微的', '苦涩的', '突然的'], answerIndex: 1
  },
  {
    cardId: 'scarce-1', wordId: 'w4', senseId: 's5', contextId: 'c6', exampleId: 'e6',
    word: 'scarce', legacyKind: 'zhDefinition', sentence: 'Clean water was scarce after the long dry season.',
    options: ['充足的', '昂贵的', '稀缺的', '普通的'], answerIndex: 2
  },
  {
    cardId: 'feasible-1', wordId: 'w5', senseId: 's6', contextId: 'c8', exampleId: 'e8',
    word: 'feasible', legacyKind: 'zhDefinition', sentence: 'The plan looked feasible with only three steps.',
    options: ['可行的', '复杂的', '昂贵的', '临时的'], answerIndex: 0
  },
  {
    cardId: 'reluctant-1', wordId: 'w6', senseId: 's7', contextId: 'c10', exampleId: 'e10',
    word: 'reluctant', legacyKind: 'zhDefinition', sentence: 'He was reluctant to leave the warm room for the rain.',
    options: ['兴奋的', '不情愿的', '谨慎的', '疲惫的'], answerIndex: 1
  },
  {
    cardId: 'coherent-1', wordId: 'w7', senseId: 's8', contextId: 'c12', exampleId: 'e12',
    word: 'coherent', legacyKind: 'zhDefinition', sentence: 'Her story was coherent, so everyone understood what happened.',
    options: ['简短的', '连贯的', '夸张的', '模糊的'], answerIndex: 1
  },
  {
    cardId: 'ambiguous-1', wordId: 'w8', senseId: 's9', contextId: 'c14', exampleId: 'e14',
    word: 'ambiguous', legacyKind: 'zhDefinition', sentence: 'The sign was ambiguous, so drivers turned both ways.',
    options: ['准确的', '熟悉的', '含糊不清的', '严肃的'], answerIndex: 2
  },
  {
    cardId: 'sustain-1', wordId: 'w9', senseId: 's10', contextId: 'c16', exampleId: 'e16',
    word: 'sustain', legacyKind: 'zhDefinition', sentence: 'The farm needs rain to sustain its crops.',
    options: ['发现', '削减', '维持', '修复'], answerIndex: 2
  },
  {
    cardId: 'deteriorate-1', wordId: 'w10', senseId: 's11', contextId: 'c18', exampleId: 'e18',
    word: 'deteriorate', legacyKind: 'zhDefinition', sentence: 'Without repairs, the old bridge began to deteriorate.',
    options: ['改善', '停留', '恶化', '消失'], answerIndex: 2
  },
  {
    cardId: 'alleviate-1', wordId: 'w11', senseId: 's12', contextId: 'c20', exampleId: 'e20',
    word: 'alleviate', legacyKind: 'zhDefinition', sentence: 'A short rest helped alleviate her headache.',
    options: ['加重', '缓解', '测量', '忽略'], answerIndex: 1
  },
  {
    cardId: 'inevitable-1', wordId: 'w12', senseId: 's13', contextId: 'c22', exampleId: 'e22',
    word: 'inevitable', legacyKind: 'zhDefinition', sentence: 'With dark clouds above us, rain seemed inevitable.',
    options: ['短暂的', '可选择的', '不可避免的', '突然的'], answerIndex: 2
  },
  {
    cardId: 'concise-1', wordId: 'w13', senseId: 's14', contextId: 'c24', exampleId: 'e24',
    word: 'concise', legacyKind: 'zhDefinition', sentence: 'Her concise email covered the main point in two lines.',
    options: ['详细的', '含糊的', '简洁的', '正式的'], answerIndex: 2
  },
  {
    cardId: 'durable-2', wordId: 'w1', senseId: 's1', contextId: 'c2', exampleId: 'e2',
    word: 'durable', legacyKind: 'enSynonym', sentence: 'A durable bag can carry heavy books for years.',
    options: ['fragile', 'lasting', 'hesitant', 'scarce'], answerIndex: 1
  },
  {
    cardId: 'subtle-2', wordId: 'w3', senseId: 's4', contextId: 'c5', exampleId: 'e5',
    word: 'subtle', legacyKind: 'enSynonym', sentence: 'The soup had a subtle taste of lemon.',
    options: ['obvious', 'slight', 'rough', 'loud'], answerIndex: 1
  },
  {
    cardId: 'scarce-2', wordId: 'w4', senseId: 's5', contextId: 'c7', exampleId: 'e7',
    word: 'scarce', legacyKind: 'enSynonym', sentence: 'Jobs were scarce in the small town.',
    options: ['common', 'rare', 'steady', 'clear'], answerIndex: 1
  },
  {
    cardId: 'feasible-2', wordId: 'w5', senseId: 's6', contextId: 'c9', exampleId: 'e9',
    word: 'feasible', legacyKind: 'enSynonym', sentence: 'A daily walk is feasible even on busy days.',
    options: ['distant', 'possible', 'risky', 'difficult'], answerIndex: 1
  },
  {
    cardId: 'reluctant-2', wordId: 'w6', senseId: 's7', contextId: 'c11', exampleId: 'e11',
    word: 'reluctant', legacyKind: 'enSynonym', sentence: 'She gave a reluctant yes after a long pause.',
    options: ['eager', 'unwilling', 'certain', 'polite'], answerIndex: 1
  },
  {
    cardId: 'coherent-2', wordId: 'w7', senseId: 's8', contextId: 'c13', exampleId: 'e13',
    word: 'coherent', legacyKind: 'enSynonym', sentence: 'He made a coherent argument from start to finish.',
    options: ['logical', 'scattered', 'brief', 'gentle'], answerIndex: 0
  },
  {
    cardId: 'ambiguous-2', wordId: 'w8', senseId: 's9', contextId: 'c15', exampleId: 'e15',
    word: 'ambiguous', legacyKind: 'enSynonym', sentence: 'His answer was ambiguous; I could not tell if he agreed.',
    options: ['exact', 'unclear', 'familiar', 'simple'], answerIndex: 1
  },
  {
    cardId: 'sustain-2', wordId: 'w9', senseId: 's10', contextId: 'c17', exampleId: 'e17',
    word: 'sustain', legacyKind: 'enSynonym', sentence: 'Small donations sustain the local library.',
    options: ['reduce', 'maintain', 'repair', 'discover'], answerIndex: 1
  },
  {
    cardId: 'deteriorate-2', wordId: 'w10', senseId: 's11', contextId: 'c19', exampleId: 'e19',
    word: 'deteriorate', legacyKind: 'enSynonym', sentence: 'His health began to deteriorate after the winter.',
    options: ['recover', 'worsen', 'improve', 'remain'], answerIndex: 1
  },
  {
    cardId: 'alleviate-2', wordId: 'w11', senseId: 's12', contextId: 'c21', exampleId: 'e21',
    word: 'alleviate', legacyKind: 'enSynonym', sentence: 'New buses may alleviate traffic in the city.',
    options: ['increase', 'ease', 'measure', 'ignore'], answerIndex: 1
  },
  {
    cardId: 'inevitable-2', wordId: 'w12', senseId: 's13', contextId: 'c23', exampleId: 'e23',
    word: 'inevitable', legacyKind: 'enSynonym', sentence: 'After years of wear, repairs to the old roof were inevitable.',
    options: ['optional', 'unavoidable', 'sudden', 'temporary'], answerIndex: 1
  },
  {
    cardId: 'concise-2', wordId: 'w13', senseId: 's14', contextId: 'c25', exampleId: 'e25',
    word: 'concise', legacyKind: 'enSynonym', sentence: 'The guide was concise, so I read it in a minute.',
    options: ['vague', 'brief', 'detailed', 'slow'], answerIndex: 1
  }
]

// The old log saved only a word and location, never the displayed gloss.
const glosses = {
  a: '一个；一（不定冠词）', above: '在……上方', after: '在……之后', agreed: '同意了', answer: '回答', argument: '论点；论证',
  bag: '包', began: '开始了', books: '书', boots: '靴子', both: '两者都', bridge: '桥', brief: '简短的',
  buses: '公共汽车', busy: '忙碌的', can: '能够', carry: '携带', certain: '确定的', change: '变化', city: '城市',
  clean: '干净的', clear: '清楚的', clouds: '云', common: '常见的', could: '能够；可能', covered: '涵盖了',
  crops: '农作物', daily: '每天的', dark: '阴暗的', days: '日子', detailed: '详细的', difficult: '困难的',
  discover: '发现', distant: '遥远的', donations: '捐款', drivers: '司机', dry: '干燥的', eager: '渴望的',
  ease: '缓解', email: '电子邮件', even: '即使', everyone: '每个人', exact: '准确的', familiar: '熟悉的',
  farm: '农场', finish: '结束', for: '为了；对……而言', fragile: '脆弱的', from: '从', gave: '给了', gentle: '温和的',
  guide: '指南', had: '有；过去式', happened: '发生了', he: '他', headache: '头痛', health: '健康', heavy: '沉重的',
  helped: '帮助了', her: '她的', hesitant: '犹豫的', his: '他的', i: '我', if: '是否；如果', ignore: '忽略',
  improve: '改善', in: '在……里面', increase: '增加', is: '是', it: '它', its: '它的', jobs: '工作机会',
  lasted: '持续了；经久不坏', lasting: '持久的', leave: '离开', lemon: '柠檬', library: '图书馆', lines: '行',
  local: '当地的', logical: '有逻辑的', long: '漫长的', looked: '看起来', loud: '响亮的', made: '做出', main: '主要的',
  maintain: '维持', many: '许多', may: '可能', measure: '测量', minute: '分钟', needs: '需要', new: '新的',
  not: '不', obvious: '明显的', of: '……的', old: '旧的', on: '在……上；在……时候', only: '仅仅', optional: '可选择的',
  pause: '停顿', plan: '计划', point: '要点', polite: '有礼貌的', possible: '可能的', rain: '雨', rare: '稀少的',
  read: '读了', recover: '恢复', reduce: '减少', remain: '保持', repair: '修理', repairs: '修理；维修',
  rest: '休息', risky: '有风险的', roof: '屋顶', room: '房间', rough: '粗糙的', scarce: '稀缺的',
  scattered: '零散的', season: '季节', seemed: '似乎', she: '她', short: '短的', showed: '显示了',
  sign: '标志；指示牌', simple: '简单的', slight: '轻微的', slow: '慢的', small: '小的', so: '所以', soup: '汤',
  start: '开始', steady: '稳定的', steps: '步骤', story: '故事', sudden: '突然的', taste: '味道', tell: '判断；说出',
  temporary: '暂时的', that: '那；引出从句', the: '这；那（定冠词）', three: '三', through: '经历；穿过', to: '去；为了',
  town: '小镇', traffic: '交通', turned: '转向', two: '二', unavoidable: '不可避免的', unclear: '不清楚的',
  understood: '理解了', unwilling: '不情愿的', upset: '难过的', us: '我们', vague: '含糊的', voice: '声音',
  walk: '散步', warm: '温暖的', was: '是（过去式）', water: '水', ways: '方向；方式', wear: '磨损', were: '是（过去式）',
  what: '什么', winter: '冬天', winters: '多个冬天', with: '有；伴随', without: '没有', worsen: '恶化',
  years: '年', yes: '同意；是的'
}

module.exports = { LEGACY_VERSION, cards, glosses }
