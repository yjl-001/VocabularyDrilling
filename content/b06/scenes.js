// Each scene names the original Atlas entry and its exact example slot.
// IDs stay with the content when rows are edited or reordered. Definitions,
// hints, tap glosses, answers and feedback are EnglishNativer drafts.
module.exports = [
  {
    contextId: 'b6c1', exampleId: 'b6e1', senseId: 's1', entry: 'durable', slot: 0,
    scene: 'The same pair goes on every hike.',
    explanation: 'The boots still work after years on wet, dirty paths.',
    glosses: {
      these: 'The ones being shown here.', boots: 'Tall shoes that cover your ankles.',
      have: 'With “survived”, connects the past to now.', survived: 'Made it through without being ruined.',
      years: 'Long periods of twelve months each.', of: 'Links the time to what happened during it.',
      muddy: 'Covered in wet dirt.', walks: 'Trips on foot.'
    },
    cards: [
      {
        id: 'b6q1', kind: 'definition', answer: 'C',
        options: [
          ['Easy to wash', 'Simple to get clean.', 'The mud tells us where the boots went. We never see them being cleaned.'],
          ['Hard to find', 'Rare or difficult to buy.', 'Years of walks tell us how the boots held up. We know nothing about the shop.'],
          ['Able to last through heavy use', 'Still in good shape after a lot of wear.'],
          ['Made just for rain', 'Designed only for wet weather.', 'Mud is one test the boots passed. They could also be worn on dry days.']
        ]
      },
      { id: 'b6q2', kind: 'listenSpell' }
    ]
  },
  {
    contextId: 'b6c2', exampleId: 'b6e2', senseId: 's1', entry: 'clothes', slot: 1,
    scene: 'A family wants to throw away fewer worn shirts.',
    explanation: 'Clothes that last can be worn again and again, so fewer end up in the trash.',
    glosses: {
      buying: 'Getting things by paying money.', clothes: 'Things you wear.',
      rather: 'With “than”, introduces the choice you leave out.', than: 'With “rather”, means instead of.',
      frequently: 'Often.', replacing: 'Getting new things in place of old ones.',
      cheap: 'Low in price.', garments: 'Pieces of clothing.', can: 'Shows what is possible.',
      reduce: 'Make the amount smaller.', household: 'From people living in one home.',
      waste: 'Things that get thrown away.', and: 'Links two possible benefits.',
      save: 'Use less of something valuable.', resources: 'Things used to make goods, like water and fuel.'
    },
    cards: [
      {
        id: 'b6q3', kind: 'synonym', answer: 'B',
        options: [
          ['fashionable', 'Popular to wear right now.', 'A shirt can be in style and still wear out quickly.'],
          ['hard-wearing', 'Able to stand a lot of use.'],
          ['expensive', 'Costing a lot of money.', 'A higher price alone cannot tell you how many wears you will get.'],
          ['recycled', 'Made from used materials.', 'The comparison is about how often you buy replacements. The fabric could be new.']
        ]
      },
      {
        id: 'b6q4', kind: 'listenChoice', answer: 'D',
        options: [
          ['wearable', 'Suitable to put on.', 'Even a shirt that wears out quickly can be worn. Listen for the first sound again.'],
          ['washable', 'Safe to clean with water.', 'The speaker compares how long clothes last. Washing never comes up.'],
          ['disposable', 'Made to throw away after use.', 'Throwing clothes away after one use would add to the waste.'],
          ['durable', 'Able to stay in good shape through a lot of use.']
        ]
      }
    ]
  },
  {
    contextId: 'b6c3', exampleId: 'b6e3', senseId: 's1', entry: 'polymer', slot: 0,
    scene: 'After years of daily use, the case still protects my phone.',
    explanation: 'The case can take everyday knocks for years. The word “light” tells us it also weighs very little.',
    glosses: {
      this: 'The particular one being shown.', flexible: 'Able to bend.',
      polymer: 'A material like plastic made of long chains of tiny parts.',
      keeps: 'Makes something stay a certain way.', my: 'Belonging to me.',
      phone: 'A device used to call people.', case: 'A cover that protects a device.',
      light: { gloss: 'Easy to carry because it weighs very little.', senseId: 'sb9ne6o8' },
      and: 'Joins two qualities of the cover.'
    },
    cards: [
      {
        id: 'b6q5', kind: 'cloze', answer: 'A',
        options: [
          ['durable', 'Able to take a lot of use without breaking.'],
          ['brittle', 'Easily broken when bent.', 'A cover that cracked when bent would give up its protection too soon.'],
          ['disposable', 'Made for a single use.', 'The same cover has been used every day for years.'],
          ['damaged', 'Already broken or harmed.', 'The speaker is naming two benefits of the material. Damage would be a problem.']
        ]
      },
      { id: 'b6q6', kind: 'spell' }
    ]
  },
  {
    contextId: 'b6c4', exampleId: 'b6e4', senseId: 's1', entry: 'jacket', slot: 1,
    scene: 'A shop offers a coat made from old bottles.',
    explanation: 'The jacket gives old materials a new use and can stay in service for many seasons.',
    glosses: {
      a: 'One example of something.', jacket: 'A short coat.', made: 'Created or produced.',
      from: 'Shows which materials were used.', recycled: 'Turned into something useful again.',
      materials: 'Things used to make a product.', can: 'Shows what is possible.',
      offer: 'Make available.', consumers: 'People who buy and use things.',
      more: 'To a greater degree.', sustainable: 'Causing less harm to the environment over time.',
      clothing: 'Things people wear.', choice: 'An option you can pick.'
    },
    cards: [{ id: 'b6q7', kind: 'listenSpell' }]
  },
  {
    contextId: 'b6c5', exampleId: 'b6e5', senseId: 'sbqn4fu', entry: 'light', slot: 0,
    scene: 'A golden patch appears on the floor by the window.',
    explanation: 'A warm glow shines through the curtains so you can see the room.',
    glosses: {
      warm: 'With a soft yellow or orange colour.', came: 'Moved or reached a place.',
      through: 'From one side to the other.', the: 'Points to specific things.',
      curtains: 'Pieces of cloth that cover a window.', into: 'To the inside of a place.',
      our: 'Belonging to us.', bedroom: 'A room where people sleep.'
    },
    cards: [
      {
        id: 'b6q8', kind: 'definition', answer: 'D',
        options: [
          ['Air moving past you', 'A breeze you can feel.', 'A breeze might move the curtains. Here the room gets a warm glow.'],
          ['Heat you feel on your skin', 'The feeling of being warm.', '“Warm” can describe a golden colour as well as temperature. Think about what you see.'],
          ['A noise from outside', 'A sound near the window.', 'You would hear a noise. The sentence describes a visible glow.'],
          ['Brightness that lets you see', 'What reaches your eyes from the sun or a lamp.']
        ]
      },
      { id: 'b6q9', kind: 'listenSpell' }
    ]
  },
  {
    contextId: 'b6c6', exampleId: 'b6e6', senseId: 'sbqn4fu', entry: 'emit', slot: 0,
    scene: 'Two lamps shine softly beside the bed.',
    explanation: 'The lamps give off a gentle glow that you can see.',
    glosses: {
      these: 'The ones being shown here.', small: 'Little in size.',
      lamps: 'Devices with bulbs that help you see in the dark.', emit: 'Give out.',
      a: 'One particular kind.', soft: 'Gentle on the eyes.', warm: 'With a yellow or orange colour.'
    },
    cards: [
      {
        id: 'b6q10', kind: 'synonym', answer: 'A',
        options: [
          ['glow', 'A soft, steady shine.'],
          ['shadow', 'A dark shape made when something blocks the sun or a lamp.', 'A shadow is the dark part behind an object. The question asks what shines out.'],
          ['flame', 'The burning part of a fire.', 'A flame can give off a glow. The word here names the glow itself.'],
          ['spark', 'A tiny flash from a fire or a wire.', 'A spark lasts a moment. The lamps give a steady shine.']
        ]
      },
      { id: 'b6q11', kind: 'spell' }
    ]
  },
  {
    contextId: 'b6c7', exampleId: 'b6e7', senseId: 'sbqn4fu', entry: 'sophisticated', slot: 0,
    scene: 'The photographer keeps taking pictures after sunset.',
    explanation: 'In the dark, less light reaches the camera. It can adjust to keep the picture clear.',
    glosses: {
      this: 'The particular one being shown.', sophisticated: 'Advanced and able to do complex things.',
      camera: 'A device that takes pictures.', adjusts: 'Changes a little to work better.',
      its: 'Belonging to that device.', settings: 'Controls such as how long the camera takes to capture a picture.',
      automatically: 'Without anyone having to do it.', in: 'Under these conditions.', low: 'Small in amount.'
    },
    cards: [
      {
        id: 'b6q12', questionVersion: 2, kind: 'cloze', answer: 'C',
        options: [
          ['humidity', 'The amount of water in the air.', 'The air can be damp or dry after sunset. The camera adjusts as the scene gets darker.'],
          ['heat', 'A high temperature.', 'The problem after sunset is seeing the subject. The air can still be warm.'],
          ['light', 'What allows you to see objects.'],
          ['speed', 'How fast something moves.', 'The picture can get dark even when the camera stays still.']
        ]
      },
      {
        id: 'b6q13', kind: 'listenChoice', answer: 'B',
        options: [
          ['height', 'How far up something is.', 'The last word starts with an L sound. The camera can stay at the same height.'],
          ['light', 'The brightness available to take a picture.'],
          ['sight', 'The ability to see.', 'The last sounds match, but the word starts with an L sound.'],
          ['night', 'The dark part of the day.', 'Night can make a scene dark. Listen for an L at the start of the word.']
        ]
      }
    ]
  },
  {
    contextId: 'b6c8', exampleId: 'b6e8', senseId: 'sbqn4fu', entry: 'light', slot: 1,
    scene: 'A school plans bigger windows.',
    explanation: 'Daylight through the windows may help students focus and let the school use less electricity.',
    glosses: {
      access: 'The chance to have or use something.', to: 'Links access with what is available.',
      natural: 'Coming from nature, here from the sky.', in: 'Inside.',
      classrooms: 'Rooms where students learn.', may: 'Shows a possible result.',
      improve: 'Make better.', students: 'People learning at school.',
      concentration: 'The ability to keep your mind on one thing.', and: 'Joins two possible results.',
      reduce: 'Make smaller.', electricity: 'Power used to run lamps and machines.',
      consumption: 'The amount used.'
    },
    cards: [{ id: 'b6q14', kind: 'listenSpell' }]
  },
  {
    contextId: 'b6c9', exampleId: 'b6e9', senseId: 'sb9ne6o8', entry: 'aluminium', slot: 0,
    scene: 'I can put the pan in my pack and barely feel its weight.',
    explanation: 'You can carry the pan on a camping trip because it weighs very little.',
    glosses: {
      this: 'The particular one being shown.', aluminium: 'A silver-coloured metal often used in cans.',
      pan: 'A container used for cooking.', is: 'Connects the pan to a description.',
      enough: 'As much as needed.', to: 'Introduces what you can do.',
      carry: 'Take something with you in your hands or bag.', camping: 'Staying outdoors in a tent.'
    },
    cards: [
      {
        id: 'b6q15', kind: 'definition', answer: 'B',
        options: [
          ['Pale in colour', 'Close to white.', 'Colour has little to do with how much effort it takes to carry a pan.'],
          ['Low in weight', 'Easy to lift.'],
          ['Bright enough to see', 'Giving off a glow.', 'The pan is going in a pack. Nobody needs it to shine.'],
          ['Small in size', 'Taking up little space.', 'Even a large pan can weigh very little. The clue is the effort of carrying it.']
        ]
      },
      {
        id: 'b6q16', kind: 'cloze', answer: 'D',
        options: [
          ['bright', 'Giving off a strong glow.', 'Brightness would help you see the pan in the dark. Here the clue is weight.'],
          ['heavy', 'Hard to lift because of its weight.', 'A heavy pan would make the pack feel much harder to carry.'],
          ['pale', 'Almost white in colour.', 'A pale colour would make no difference to the weight on your back.'],
          ['light', 'Easy to lift because it weighs little.']
        ]
      },
      { id: 'b6q17', kind: 'listenSpell' }
    ]
  },
  {
    contextId: 'b6c10', exampleId: 'b6e10', senseId: 'sb9ne6o8', entry: 'unnecessary', slot: 0,
    scene: 'We want to keep the weight of our packs down.',
    explanation: 'The jacket weighs very little. The heavy boots would add extra weight to your pack.',
    glosses: {
      bring: 'Take something with you.', a: 'One, without saying which one.',
      jacket: 'A short coat.', but: 'Introduces a contrast.', heavy: 'Weighing a lot.',
      boots: 'Tall shoes that cover your ankles.', are: 'Links several things to a description.',
      unnecessary: 'More than you need.'
    },
    cards: [
      {
        id: 'b6q18', questionVersion: 2, kind: 'synonym', answer: 'C',
        options: [
          ['waterproof', 'Able to keep rain out.', 'The heavy boots give a clue about weight. We hear nothing about rain.'],
          ['comfortable', 'Pleasant to wear.', 'A heavy jacket can feel comfortable too. The clue here is how much it weighs.'],
          ['lightweight', 'Weighing very little.'],
          ['oversized', 'Larger than the usual size.', 'A large jacket can weigh very little. The speaker gives no size.']
        ]
      },
      {
        id: 'b6q19', questionVersion: 2, kind: 'listenChoice', answer: 'A',
        options: [
          ['light', 'Easy to carry because it weighs very little.'],
          ['tight', 'Fitting very closely.', 'The word begins with an L sound. The speaker gives no advice on fit.'],
          ['white', 'The colour of fresh snow.', 'The speaker starts the word with an L sound, and compares the jacket with heavy boots.'],
          ['right', 'Suitable for the purpose.', 'Listen for the L sound. It starts the word that tells you how little the jacket weighs.']
        ]
      },
      { id: 'b6q20', kind: 'spell' },
      { id: 'b6q21', kind: 'listenSpell' }
    ]
  }
]
