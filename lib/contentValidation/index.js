const { approvedIfPresent, currentVersion, filled, identifier, english, normalized, phrase, checkExample } = require('./text')
const { checkPlan, checkCard } = require('./questions')
const { canChangeOrder } = require('./spellingOrder')
const { checkMedia } = require('./media')
const { checkPolicy } = require('./policy')

const TABLES = ['words', 'forms', 'books', 'sources', 'senses', 'contexts', 'examples', 'plans', 'cards', 'audio', 'images']
const REVIEWED = ['sources', 'senses', 'examples', 'plans', 'cards', 'audio', 'images']

function indexPackage(content, fail) {
  const index = {}
  for (const table of TABLES) {
    const rows = content[table]
    const byId = new Map()
    index[table] = byId
    if (!Array.isArray(rows)) {
      fail('expected array ' + table)
      continue
    }
    for (const [position, row] of rows.entries()) {
      if (!identifier(row?.id)) fail(table + '[' + position + '] missing id')
      else if (byId.has(row.id)) fail(table + ' duplicate id ' + row.id)
      else byId.set(row.id, row)
    }
  }
  return index
}

function checkEditorial(index, location, contentVersion) {
  for (const table of TABLES) {
    for (const row of index[table].values()) {
      const { fail, gap } = location(row, table, row.id)
      if (!currentVersion(contentVersion, row, row.target, row.lookups, row.question,
        row.question?.options, row.question?.acceptedAnswers)) {
        fail('mismatched contentVersion')
      }
      if (!REVIEWED.includes(table)) {
        if (!approvedIfPresent(row)) gap('unapproved record')
        continue
      }
      if (table !== 'sources' && !index.sources.has(row.sourceId)) fail('unknown sourceId')
      if (row.reviewStatus !== 'approved' || !identifier(row.reviewId)) gap('missing approval or reviewId')
      if (table === 'sources' && ![row.entryId, row.license, row.attribution].every(filled)) {
        fail('missing source entry, license or attribution')
      }
    }
  }
}

function checkWords(content, index, location, root) {
  const lemmas = new Map()
  const primary = new Set()
  for (const sense of index.senses.values()) {
    const { fail } = location(sense, 'senses', sense.id)
    if (!index.words.has(sense.wordId) || typeof sense.primary !== 'boolean') fail('invalid wordId or primary')
    if (sense.primary === true) primary.add(sense.wordId)
    const definitions = [sense.definition]
    if (sense.simplerDefinition !== undefined) definitions.push(sense.simplerDefinition)
    if (definitions.some(text => !english(text) || phrase(text) === 'pending')) {
      fail('missing or invalid English definition')
    }
  }
  if (!index.words.size) root.fail('empty word inventory')
  for (const word of index.words.values()) {
    const { fail, gap } = location(word, 'words', word.id)
    const name = normalized(word.lemma)
    if (!english(word.lemma)) fail('invalid lemma')
    if (lemmas.has(name)) fail('duplicate lemma with ' + lemmas.get(name))
    lemmas.set(name, word.id)
    if (!primary.has(word.id)) gap('missing primary sense')
  }
  const spellings = new Map()
  for (const form of index.forms.values()) {
    const key = JSON.stringify([form.wordId, normalized(form.locale), normalized(form.text)])
    if (spellings.has(key)) location(form, 'forms', form.id).fail('duplicate form with ' + spellings.get(key))
    spellings.set(key, form.id)
    if (!index.words.has(form.wordId) || !identifier(form.locale) || !english(form.text) ||
        form.text.toLowerCase() !== normalized(form.text)) {
      location(form, 'forms', form.id).fail('invalid wordId, locale or form text')
    }
  }
  for (const book of index.books.values()) {
    if (!index.sources.has(book.sourceId) || !filled(book.sourceVersion)) {
      location(book, 'books', book.id).fail('unknown source or missing sourceVersion')
    }
  }
  if (!Array.isArray(content.memberships)) return root.fail('expected memberships array')
  const seen = new Set()
  for (const item of content.memberships) {
    const key = JSON.stringify([item?.wordId, item?.bookId])
    if (!currentVersion(content.contentVersion, item)) {
      root.fail('membership ' + key + ' mismatched contentVersion')
    }
    if (!approvedIfPresent(item)) root.gap('unapproved membership ' + key)
    if (!index.words.has(item?.wordId) || !index.books.has(item?.bookId) || seen.has(key)) {
      root.fail('invalid or duplicate membership ' + key)
    }
    seen.add(key)
  }
}

function checkContexts(index, policies, targets, location) {
  const sentences = new Map()
  const prompts = new Map()
  for (const context of index.contexts.values()) {
    if (!index.senses.has(context.senseId) || !english(context.scene)) {
      location(context, 'contexts', context.id).fail('invalid senseId or English scene')
    }
  }
  for (const example of index.examples.values()) {
    const { fail } = location(example, 'examples', example.id)
    const senseId = index.contexts.get(example.contextId)?.senseId
    const form = index.forms.get(example.target?.formId)
    const wordId = index.senses.get(senseId)?.wordId
    if (!form || form.wordId !== wordId || !policies.get(senseId)?.formIds.has(form.id)) {
      fail('unknown context or target form outside this sense')
    }
    const key = JSON.stringify([senseId, phrase(example.text)])
    if (sentences.has(key)) fail('repeated example ' + sentences.get(key))
    sentences.set(key, example.id)
    const { start, end } = example.target || {}
    if (typeof example.text === 'string' && Number.isInteger(start) && Number.isInteger(end)) {
      // Compare the visible words on each side of the blank. Replacing a
      // regional spelling cannot supply a second context or sound proof.
      const prompt = JSON.stringify([senseId, phrase(example.text.slice(0, start)), phrase(example.text.slice(end))])
      if (prompts.has(prompt)) fail('repeated example after masking ' + prompts.get(prompt))
      prompts.set(prompt, example.id)
    }
    checkExample(example, form, targets.get(wordId) || [], index.senses, wordId, fail)
  }
}

function checkListening(listening, location, gap) {
  if (new Set(listening.map(({ card }) => card.exampleIds[0])).size < 2) {
    return gap('need listenSpell on two different examples')
  }
  for (const { card, display } of listening) {
    // C03 binds the first successful sentence playback. C07 excludes
    // cards containing that sentence from the second verification.
    for (const id of card.exampleIds) {
      const next = listening.filter(row => !row.card.exampleIds.includes(id))
      if (!canChangeOrder(display, next)) {
        location(card, 'cards', card.id).gap('need another sentence with a different safe spelling order after ' + id)
      }
    }
  }
}

function checkCoverage(index, policies, targets, location) {
  const validPlans = new Map()
  const plansByForm = new Map()
  for (const plan of index.plans.values()) {
    const { fail } = location(plan, 'plans', plan.id)
    if (plansByForm.has(plan.formId)) fail('duplicate plan for form ' + plansByForm.get(plan.formId))
    plansByForm.set(plan.formId, plan.id)
    if (checkPlan(plan, index.forms.get(plan.formId), fail)) validPlans.set(plan.id, plan)
  }

  const usedContexts = new Set()
  const cardsBySense = Map.groupBy(index.cards.values(), card => card.senseId)
  for (const card of index.cards.values()) {
    if (!index.senses.has(card.senseId)) location(card, 'cards', card.id).fail('unknown senseId')
  }
  for (const sense of index.senses.values()) {
    const { wordId } = sense
    const policy = policies.get(sense.id)
    const registry = {
      forms: index.forms, senses: index.senses, images: index.images, sources: index.sources, validPlans, wordId,
      targets: targets.get(wordId) || [], formIds: policy?.formIds || new Set(), variants: policy?.variants || []
    }
    const contexts = new Set()
    const meanings = new Set()
    const usages = new Set()
    const listening = []
    const coveredForms = new Set()
    for (const card of cardsBySense.get(sense.id) || []) {
      const { fail } = location(card, 'cards', card.id)
      const { contextId, exampleIds, dimension } = card
      if (index.contexts.get(contextId)?.senseId !== sense.id ||
          !Array.isArray(exampleIds) || ![1, 2].includes(exampleIds.length) ||
          new Set(exampleIds).size !== exampleIds.length ||
          exampleIds.some(id => index.examples.get(id)?.contextId !== contextId)) {
        fail('invalid context or exampleIds')
        continue
      }
      const examples = exampleIds.map(id => index.examples.get(id))
      const checked = checkCard(card, examples, registry, fail)
      if (!checked) continue
      if (policy?.mode === 'exempt' && ['spell', 'listenSpell'].includes(card.kind)) {
        fail('exempt sense cannot receive spelling cards')
        continue
      }
      contexts.add(contextId)
      usedContexts.add(contextId)
      if (dimension === 'meaning') meanings.add(contextId)
      if (dimension === 'usage') usages.add(contextId)
      if (dimension === 'soundForm' && checked.display) listening.push({ card, display: checked.display })
      if (Array.isArray(card.question?.acceptedAnswers)) {
        for (const answer of card.question.acceptedAnswers) coveredForms.add(answer?.formId)
      }
    }
    const { gap } = location(sense, 'senses', sense.id)
    const minimum = sense.primary ? 4 : 2
    if (contexts.size < minimum) gap('expected ' + minimum + ' distinct playable contexts, found ' + contexts.size)
    if (!meanings.size || !usages.size || new Set([...meanings, ...usages]).size < 2) {
      gap('need meaning and usage in different contexts')
    }
    if (policy?.mode !== 'exempt') checkListening(listening, location, gap)
    for (const id of policy?.required || []) {
      if (!coveredForms.has(id)) gap('missing spelling exercise for ' + id)
    }
  }
  for (const context of index.contexts.values()) {
    if (!usedContexts.has(context.id)) location(context, 'contexts', context.id).gap('context has no card')
  }
}

/** Validate an A01 package with B02 media bindings and a B03 spelling policy.
 * Draft gaps can be reported without approving a release. Structural errors
 * are fatal in both modes. No records or runtime content are modified.
 */
function validateContentPackage(content, { mode = 'release' } = {}) {
  const errors = []
  const warnings = []
  const report = { errors, warnings }
  function at(path) {
    return {
      fail: message => errors.push(path + ': ' + message),
      gap: message => (mode === 'draft' ? warnings : errors).push(path + ': ' + message)
    }
  }
  const root = at('package')
  if (!['draft', 'release'].includes(mode)) root.fail('unknown mode')
  if (!identifier(content?.contentVersion)) root.fail('missing contentVersion')
  if (!content || typeof content !== 'object' || Array.isArray(content)) return report
  const index = indexPackage(content, root.fail)
  function location(row, table, id) {
    const example = index.examples.get(row?.exampleId)
    const senseId = row?.senseId || index.contexts.get(row?.contextId || example?.contextId)?.senseId
    const wordId = row?.wordId || index.senses.get(senseId)?.wordId || index.forms.get(row?.formId)?.wordId
    return at([wordId, senseId, table, id].filter(identifier).join('/'))
  }
  if (content.reviewStatus !== undefined && content.reviewStatus !== 'approved') root.gap('package not approved')
  const { withdrawnCardIds = [] } = content
  if (!Array.isArray(withdrawnCardIds) || new Set(withdrawnCardIds).size !== withdrawnCardIds.length) {
    root.fail('invalid or duplicate withdrawnCardIds')
  } else {
    for (const id of withdrawnCardIds) {
      if (!identifier(id)) root.fail('invalid withdrawn card ID')
      else if (index.cards.has(id)) root.fail('withdrawn card still active: ' + id)
    }
  }
  checkEditorial(index, location, content.contentVersion)
  checkWords(content, index, location, root)
  const forms = Map.groupBy(index.forms.values(), form => form.wordId)
  const targets = new Map()
  for (const word of index.words.values()) {
    const variants = (forms.get(word.id) || []).map(form => form.text)
    targets.set(word.id, [word.lemma, ...variants].map(phrase).filter(Boolean))
  }
  const policies = checkPolicy(content, index, location, root)
  checkContexts(index, policies, targets, location)
  checkCoverage(index, policies, targets, location)
  checkMedia(index, location)
  return report
}

module.exports = { validateContentPackage }
