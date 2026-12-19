// D01 offline practice sample. Original project copy, including revisions to
// the two scenes per sense from content/SOURCES.md. See docs/D01/README.md.
// Preserve A04 word, sense, context and example IDs. These are new exercises.
const { glosses } = require('./englishGlosses')

const lessons = [
  {
    word: 'durable', wordId: 'w1', senseId: 's1', formId: 'f1',
    definition: 'Strong enough to last a long time.',
    reading: {
      id: 'r01', contextId: 'c1', exampleId: 'e1', kind: 'definition',
      text: 'The durable boots lasted through many winters.',
      options: ['Easy to break', 'Able to last for years', 'Made in a hurry', 'Hard to find'], answer: 'B',
      explanation: 'The same boots kept going winter after winter.'
    },
    cloze: {
      id: 'u01', contextId: 'c2', exampleId: 'e2', scene: 'A bag that stays in good shape',
      text: 'A durable bag can carry heavy books for years.',
      options: ['fragile', 'narrow', 'durable', 'rare'], answer: 'C',
      explanation: 'The bag holds heavy books for years without tearing.'
    }
  },
  {
    word: 'subtle', wordId: 'w3', senseId: 's4', formId: 'f5',
    definition: 'So slight that it is hard to notice.',
    reading: {
      id: 'r02', contextId: 'c4', exampleId: 'e4', kind: 'synonym',
      text: 'A subtle change in his voice showed that he was upset.',
      options: ['obvious', 'rough', 'loud', 'slight'], answer: 'D',
      explanation: 'His voice changed just a little, but it gave away his feelings.'
    },
    cloze: {
      id: 'u02', contextId: 'c5', exampleId: 'e5', scene: 'I could barely taste the fruit.',
      text: 'The soup had a subtle taste of lemon.',
      options: ['subtle', 'strong', 'bitter', 'sharp'], answer: 'A',
      explanation: 'There was just a hint of lemon in the soup.'
    }
  },
  {
    word: 'scarce', wordId: 'w4', senseId: 's5', formId: 'f6',
    definition: 'Hard to find because there is so little.',
    reading: {
      id: 'r03', contextId: 'c6', exampleId: 'e6', kind: 'definition',
      text: 'Clean water was scarce after the long dry season.',
      options: ['Safe to drink', 'Easy to get', 'In short supply', 'Free of charge'], answer: 'C',
      explanation: 'After months without rain, little water was left.'
    },
    cloze: {
      id: 'u03', contextId: 'c7', exampleId: 'e7', scene: 'Few businesses were hiring.',
      text: 'Jobs were scarce in the small town.',
      options: ['steady', 'scarce', 'common', 'flexible'], answer: 'B',
      explanation: 'There were very few jobs for people who wanted work.'
    }
  },
  {
    word: 'feasible', wordId: 'w5', senseId: 's6', formId: 'f7',
    definition: 'Possible with what you have.',
    reading: {
      id: 'r04', contextId: 'c8', exampleId: 'e8', kind: 'synonym',
      text: 'The plan looked feasible because we had enough time and money.',
      options: ['possible', 'distant', 'risky', 'difficult'], answer: 'A',
      explanation: 'We had what we needed to carry out the plan.'
    },
    cloze: {
      id: 'u04', contextId: 'c9', exampleId: 'e9', scene: 'I can always spare ten minutes.',
      text: 'A daily walk is feasible even on busy days.',
      options: ['impossible', 'costly', 'distant', 'feasible'], answer: 'D',
      explanation: 'A short walk can fit into a busy day.'
    }
  },
  {
    word: 'reluctant', wordId: 'w6', senseId: 's7', formId: 'f8',
    definition: 'Unsure or unwilling to do something.',
    reading: {
      id: 'r05', contextId: 'c10', exampleId: 'e10', kind: 'definition',
      text: 'He was reluctant to leave the warm room for the rain.',
      options: ['Ready to rush out', 'Excited to go', 'Unable to move', 'Not keen to go'], answer: 'D',
      explanation: 'He wanted to stay warm and dry inside.'
    },
    cloze: {
      id: 'u05', contextId: 'c11', exampleId: 'e11', scene: 'She would rather have said no.',
      text: 'She gave a reluctant yes after a long pause.',
      options: ['eager', 'cheerful', 'reluctant', 'confident'], answer: 'C',
      explanation: 'She took time to agree because she had doubts.'
    }
  },
  {
    word: 'coherent', wordId: 'w7', senseId: 's8', formId: 'f9',
    definition: 'Clear because the parts fit together.',
    reading: {
      id: 'r06', contextId: 'c12', exampleId: 'e12', kind: 'synonym',
      text: 'Her story was coherent, so everyone understood what happened.',
      options: ['scattered', 'logical', 'brief', 'gentle'], answer: 'B',
      explanation: 'The events fit together, so the story made sense.'
    },
    cloze: {
      id: 'u06', contextId: 'c13', exampleId: 'e13', scene: 'Each point followed from the last.',
      text: 'He made a coherent argument from start to finish.',
      options: ['weak', 'confusing', 'broken', 'coherent'], answer: 'D',
      explanation: 'The steps in his argument were easy to follow.'
    }
  },
  {
    word: 'ambiguous', wordId: 'w8', senseId: 's9', formId: 'f10',
    definition: 'Open to more than one meaning.',
    reading: {
      id: 'r07', contextId: 'c14', exampleId: 'e14', kind: 'definition',
      text: 'The sign was ambiguous, so some drivers turned left and others turned right.',
      options: ['Clear to everyone', 'Open to two readings', 'Written by hand', 'Easy to see'], answer: 'B',
      explanation: 'Drivers read the same sign in two different ways.'
    },
    cloze: {
      id: 'u07', contextId: 'c15', exampleId: 'e15', scene: 'Did he mean yes or no?',
      text: 'His answer was ambiguous. I could not tell if he agreed.',
      options: ['ambiguous', 'clear', 'exact', 'direct'], answer: 'A',
      explanation: 'His words could mean either yes or no.'
    }
  },
  {
    word: 'sustain', wordId: 'w9', senseId: 's10', formId: 'f11',
    variants: [['f16', 'sustains'], ['f17', 'sustained'], ['f18', 'sustaining']],
    definition: 'To keep something alive or going.',
    reading: {
      id: 'r08', contextId: 'c16', exampleId: 'e16', kind: 'synonym',
      text: 'The farm needs rain to sustain its crops.',
      options: ['reduce', 'repair', 'support', 'discover'], answer: 'C',
      explanation: 'Rain gives the crops the water they need to grow.'
    },
    cloze: {
      id: 'u08', contextId: 'c17', exampleId: 'e17', scene: 'The gifts keep the doors open.',
      text: 'Small donations sustain the local library.',
      options: ['replace', 'close', 'damage', 'sustain'], answer: 'D',
      explanation: 'The money helps the library keep running.'
    }
  },
  {
    word: 'deteriorate', wordId: 'w10', senseId: 's11', formId: 'f12',
    variants: [['f19', 'deteriorates'], ['f20', 'deteriorated'], ['f21', 'deteriorating']],
    definition: 'To get worse over time.',
    reading: {
      id: 'r09', contextId: 'c18', exampleId: 'e18', kind: 'definition',
      text: 'Without repairs, the old bridge began to deteriorate.',
      options: ['Get worse', 'Stay the same', 'Grow stronger', 'Change location'], answer: 'A',
      explanation: 'Damage to the bridge got worse as it went unfixed.'
    },
    cloze: {
      id: 'u09', contextId: 'c19', exampleId: 'e19', scene: 'He felt weaker every week.',
      text: 'His health began to deteriorate after the winter.',
      options: ['improve', 'deteriorate', 'recover', 'stabilize'], answer: 'B',
      explanation: 'He was getting less healthy as the weeks passed.'
    }
  },
  {
    word: 'alleviate', wordId: 'w11', senseId: 's12', formId: 'f13',
    variants: [['f22', 'alleviates'], ['f23', 'alleviated'], ['f24', 'alleviating']],
    definition: 'To make pain or a problem less severe.',
    reading: {
      id: 'r10', contextId: 'c20', exampleId: 'e20', kind: 'synonym',
      text: 'A short rest helped alleviate her headache.',
      options: ['increase', 'ignore', 'measure', 'ease'], answer: 'D',
      explanation: 'After she rested, her head hurt less.'
    },
    cloze: {
      id: 'u10', contextId: 'c21', exampleId: 'e21', scene: 'Fewer cars would mean shorter lines.',
      text: 'New buses may alleviate traffic congestion in the city.',
      options: ['increase', 'ignore', 'alleviate', 'measure'], answer: 'C',
      explanation: 'More people on buses could mean fewer cars clogging the roads.'
    }
  },
  {
    word: 'inevitable', wordId: 'w12', senseId: 's13', formId: 'f14',
    definition: 'Certain to happen.',
    reading: {
      id: 'r11', contextId: 'c22', exampleId: 'e22', kind: 'definition',
      text: 'With dark clouds above us, rain seemed inevitable.',
      options: ['Over very soon', 'Easy to avoid', 'Sure to happen', 'A complete surprise'], answer: 'C',
      explanation: 'The clouds made rain look certain.'
    },
    cloze: {
      id: 'u11', contextId: 'c23', exampleId: 'e23', scene: 'There was no way around fixing it.',
      text: 'After years of wear, repairs to the old roof were inevitable.',
      options: ['inevitable', 'optional', 'unlikely', 'unnecessary'], answer: 'A',
      explanation: 'The roof was so worn that someone had to fix it.'
    }
  },
  {
    word: 'concise', wordId: 'w13', senseId: 's14', formId: 'f15',
    definition: 'Clear and short, with no extra words.',
    reading: {
      id: 'r12', contextId: 'c24', exampleId: 'e24', kind: 'synonym',
      text: 'Her concise email covered the main point in two lines.',
      options: ['brief', 'vague', 'detailed', 'slow'], answer: 'A',
      explanation: 'Two lines were enough to say what mattered.'
    },
    cloze: {
      id: 'u12', contextId: 'c25', exampleId: 'e25', scene: 'It gave just the facts I needed.',
      text: 'The guide was concise, so I read it in a minute.',
      options: ['long', 'concise', 'vague', 'complex'], answer: 'B',
      explanation: 'The guide was quick to read because it used so few words.'
    }
  }
]

function buildSample() {
  const sample = {
    contentVersion: 'english-choice-v1',
    words: [], forms: [], senses: [], contexts: [], examples: [], cards: [],
    books: [], memberships: [], plans: [], audio: [], images: [],
    sources: [{ id: 'sample', entryId: 'D01', attribution: 'EnglishNativer', license: 'Project prototype' }]
  }
  for (const { word, wordId, senseId, definition, formId, variants = [] } of lessons) {
    sample.words.push({ id: wordId, lemma: word })
    sample.forms.push({ id: formId, wordId, text: word, locale: 'en' })
    for (const [id, text] of variants) sample.forms.push({ id, wordId, text, locale: 'en' })
    sample.senses.push({ id: senseId, wordId, definition, primary: true })
  }
  for (const stage of ['reading', 'cloze']) {
    for (const lesson of lessons) {
      const { word, formId, senseId, definition } = lesson
      const { id, text, contextId, exampleId, kind = 'cloze', scene = '', options, answer, explanation } = lesson[stage]
      const lookups = []
      let target
      const words = /[a-z]+/gi
      let match
      while ((match = words.exec(text))) {
        const { 0: token, index: start } = match
        const key = token.toLowerCase()
        const range = { start, end: start + token.length }
        if (key === word) target = { ...range, formId }
        else lookups.push({ ...range, gloss: glosses[id + '.' + key] || glosses[key] })
      }
      sample.contexts.push({ id: contextId, senseId, scene })
      sample.examples.push({ id: exampleId, contextId, text, target, lookups, sourceId: 'sample' })
      sample.cards.push({
        id, senseId, contextId, exampleIds: [exampleId], kind,
        dimension: kind === 'cloze' ? 'usage' : 'meaning', questionVersion: 1,
        question: {
          options: options.map((label, i) => ({
            id: 'ABCD'[i], label,
            gloss: label === word ? definition : glosses[label]
          })),
          correctOptionId: answer, explanation
        }
      })
    }
  }
  return sample
}

module.exports = { sample: buildSample() }
