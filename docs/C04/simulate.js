// Offline sensitivity check. An input day represents a successful, eligible
// listening review of a required sense. Day zero is its actual mastery date.
const REVIEW_DAYS = [3, 10, 24, 54]
const TRIALS = [
  { to90: 3, to100: 7 },
  { to90: 7, to100: 14 },
  { to90: 14, to100: 30 }
]

function simulate(reviews, { to90, to100 }) {
  let last = 0
  let day90 = null
  let day100 = null
  for (const day of reviews) {
    const gap = day - last
    if (day90 === null && gap >= to90) day90 = day
    else if (day90 !== null && day100 === null && gap >= to100) day100 = day
    last = day
  }
  return { day90, day100, last }
}

// Each opportunity may be taken or missed. No probabilities or learner data.
const histories = REVIEW_DAYS.reduce((rows, day) =>
  rows.concat(rows.map(row => [...row, day])), [[]])

for (const trial of TRIALS) {
  const results = histories.map(history => simulate(history, trial))
  const regular = simulate(REVIEW_DAYS, trial)
  const reached90 = results.filter(row => row.day90 !== null)
  const reached100 = results.filter(row => row.day100 !== null)
  const observedDay = REVIEW_DAYS[REVIEW_DAYS.length - 1]
  const wouldDrop = reached90.filter(row => observedDay - row.last >= 30)
  console.log({
    ...trial, histories: histories.length,
    regularDay90: regular.day90, regularDay100: regular.day100,
    reached90: reached90.length, reached100: reached100.length,
    wouldDropAfter30Days: wouldDrop.length
  })
}
