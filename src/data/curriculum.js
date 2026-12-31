export const MEDIA_ASSETS = {
  hero: '/src/assets/images/hero_speaksphere_learning_1798470037635.jpg',
  speaking: '/src/assets/images/module_speaking_practice_1798470038159.jpg',
  campus: '/src/assets/images/campus_institutions_1798470039152.jpg',
  storyworld: '/src/assets/images/storyworld_editorial_1798470037593.jpg',
};

export const LSRW_OVERVIEW = [
  {
    id: 'listening',
    title: 'Listening',
    subtitle: 'Comprehend accents, stories & everyday dialogue',
    description:
      'Build real-world listening stamina with narrated dialogues, railway announcements, academic talks, comprehension quizzes, and guided summary tasks.',
    features: [
      { title: 'Audio comprehension', text: 'Hear realistic conversations at adjustable playback speed with optional transcript reveal.' },
      { title: 'Everyday conversations', text: 'Train your ear across markets, stations, clinics, and college corridors.' },
      { title: 'Story listening', text: 'Follow short regional and global stories designed to sharpen context clues.' },
      { title: 'Listen and summarize', text: 'Capture main ideas in your own words and track recall accuracy.' },
    ],
  },
  {
    id: 'speaking',
    title: 'Speaking',
    subtitle: 'Fluency, pronunciation & confident expression',
    description:
      'Move past hesitation with structured speaking prompts, AI conversation partners, pronunciation labs, group discussions, and career mock interviews.',
    features: [
      { title: 'AI speaking partner', text: 'Respond aloud or via text inside realistic scenarios with gentle corrections.' },
      { title: 'Pronunciation practice', text: 'Check syllable stress, rhythm, and clarity using browser speech recognition.' },
      { title: 'Public speaking & GD', text: 'Structure viewpoints, counter-arguments, and transitions for seminars.' },
      { title: 'Mock interviews', text: 'Rehearse self-introductions, behavioral questions, and follow-ups.' },
    ],
  },
  {
    id: 'reading',
    title: 'Reading',
    subtitle: 'Class-wise passages, vocabulary & speed',
    description:
      'Develop deep comprehension across stories, science briefs, and professional articles with timed reading metrics (WPM) and instant vocabulary saving.',
    features: [
      { title: 'Class-wise passages', text: 'Graded texts matched to your reading proficiency, not only your school grade.' },
      { title: 'Vocabulary in context', text: 'Save unfamiliar words directly to your spaced-repetition revision deck.' },
      { title: 'Timed reading', text: 'Measure reading speed in words per minute alongside accuracy scores.' },
      { title: 'Guided summarization', text: 'Distill longer articles into concise takeaways and thesis lines.' },
    ],
  },
  {
    id: 'writing',
    title: 'Writing',
    subtitle: 'Grammar, emails, essays & workplace clarity',
    description:
      'Strengthen written English from clear sentence construction to polished paragraphs, formal letters, workplace emails, and structured essays.',
    features: [
      { title: 'Sentence construction', text: 'Fix tense agreement, prepositions, and word order with native-language explanations.' },
      { title: 'Paragraphs & essays', text: 'Practice topic sentences, supporting evidence, and cohesive conclusions.' },
      { title: 'Letters & emails', text: 'Draft leave requests, client updates, and internship cover emails.' },
      { title: 'AI Writing Assistant', text: 'Receive rubric scores for grammar, vocabulary, clarity, and upgraded rewrites.' },
    ],
  },
];

export const PROGRAMMES = [
  {
    index: '01',
    title: 'School Learners',
    audience: 'Classes 1–12',
    description: 'Foundational phonics, storytelling, grammar building, and oral confidence aligned to everyday classroom life.',
  },
  {
    index: '02',
    title: 'Intermediate Students',
    audience: 'Classes 11–12',
    description: 'Timed reading comprehension, structured essays, exam-ready summaries, and seminar speaking habits.',
  },
  {
    index: '03',
    title: 'College & Graduates',
    audience: 'UG, PG & Job Seekers',
    description: 'Group discussions, debate structure, resume-ready email writing, and mock HR and technical interviews.',
  },
  {
    index: '04',
    title: 'Working Professionals',
    audience: 'Early & Mid-Career',
    description: 'Concise meeting updates, client communication, presentation pacing, and crisp executive email tone.',
  },
];

export const TESTIMONIALS = [
  {
    quote:
      'Our Class 8 students used to stay quiet during English period even when they understood the chapter. After six weeks of separate LSRW placement, teachers saw hesitant readers leading short dialogues aloud.',
    name: 'Padma Rao',
    role: 'Principal, Vidya Kiran High School',
    location: 'Hyderabad',
  },
  {
    quote:
      'Getting grammar explanations in Telugu right beside the corrected English sentence removed the guesswork. My mock interview clarity score improved steadily before campus placements.',
    name: 'Harsha Vardhan',
    role: 'Final-Year B.Tech Student',
    location: 'Vijayawada',
  },
  {
    quote:
      'As a parent, seeing four separate levels instead of one generic mark finally made sense. I can encourage my daughter on Speaking while celebrating her strong Reading score.',
    name: 'Kavitha Nair',
    role: 'Parent of Class 9 Student',
    location: 'Bengaluru',
  },
];

export const FAQS = [
  {
    question: 'Why does SpeakSphere AI track four separate LSRW proficiency levels?',
    answer:
      'A learner rarely grows evenly across every skill. A Class 8 student may read at an Advanced level while speaking at a Beginner level. Separate proficiency scores let the study planner target the real gap instead of assigning generic grade-level worksheets.',
  },
  {
    question: 'Which native languages does the AI English Tutor support?',
    answer:
      'The AI Tutor explains grammar rules, vocabulary nuances, and sentence corrections in Telugu, Hindi, Tamil, Kannada, Malayalam, and Marathi—or entirely in simple English whenever the learner prefers.',
  },
  {
    question: 'Can students still practise speaking if they do not have a microphone?',
    answer:
      'Yes. Every Speaking module, Conversation Simulator, Pronunciation Lab, and Debate Arena offers a complete text-based alternative alongside browser voice input and audio playback.',
  },
  {
    question: 'How are school, college, parent, and student permissions kept separate?',
    answer:
      'SpeakSphere AI enforces role-based access through Firebase Authentication and Firestore Security Rules. Students access only their own private records, parents view verified linked children, teachers see assigned classes, and administrators cannot be self-assigned during sign-up.',
  },
  {
    question: 'Does the platform support offline learning?',
    answer:
      'Yes. SpeakSphere AI ships as an installable Progressive Web App with cached static assets and offline-ready reading, listening, and vocabulary revision flows that work smoothly on low-bandwidth connections.',
  },
];

export const PLACEMENT_QUESTIONS = [
  // Listening
  {
    id: 'l1',
    skill: 'listening',
    prompt: 'Audio transcript: "The Vijayawada Express originally scheduled for 6:15 PM will now depart from Platform 4 at 6:40 PM." How late is the train?',
    options: ['15 minutes', '25 minutes', '40 minutes', 'On time'],
    correctIndex: 1,
  },
  {
    id: 'l2',
    skill: 'listening',
    prompt: 'Audio transcript: "Could you please lower the air conditioner a little? We have an elderly patient waiting near the window." What is the speaker politely asking for?',
    options: ['To open the window', 'To make the room slightly warmer', 'To close the clinic', 'To call a taxi'],
    correctIndex: 1,
  },
  {
    id: 'l3',
    skill: 'listening',
    prompt: 'Audio transcript: "Although the prototype missed our Friday target, the testing team resolved both memory leaks before Monday’s review." What happened by Monday?',
    options: ['The review was cancelled', 'Both technical issues were fixed', 'A new prototype was rejected', 'The team took leave'],
    correctIndex: 1,
  },
  // Speaking (pragmatics & natural spoken response)
  {
    id: 's1',
    skill: 'speaking',
    prompt: 'At a restaurant, the server asks "Are you ready to order?" Which response sounds most polite and natural?',
    options: ['Give me dosa fast.', 'Yes, could I please have a masala dosa and a filter coffee?', 'I am eating masala dosa.', 'You bring coffee now.'],
    correctIndex: 1,
  },
  {
    id: 's2',
    skill: 'speaking',
    prompt: 'During a job interview, you didn’t hear the interviewer’s question clearly. What should you say?',
    options: ['Speak loudly again.', 'What did you tell?', 'Pardon me, could you please repeat the last part of the question?', 'I cannot hear you properly.'],
    correctIndex: 2,
  },
  {
    id: 's3',
    skill: 'speaking',
    prompt: 'How would you disagree respectfully in a group discussion?',
    options: ['Your idea is totally wrong.', 'I see your point, though I would look at the cost factor a little differently.', 'Stop talking, listen to me.', 'Nobody thinks like that.'],
    correctIndex: 1,
  },
  // Reading
  {
    id: 'r1',
    skill: 'reading',
    prompt: 'Passage: "Solar pumps have reduced evening irrigation wait times for small farms across the district, though battery upkeep still requires periodic training." What is the main idea?',
    options: ['Solar pumps are too expensive for farms', 'Solar pumps help farms but need maintenance training', 'Evening irrigation is no longer needed', 'Small farms stopped using batteries'],
    correctIndex: 1,
  },
  {
    id: 'r2',
    skill: 'reading',
    prompt: 'In the sentence "She gave a concise summary before the bell rang," what does "concise" mean?',
    options: ['Confusing and noisy', 'Short and clear', 'Slow and repetitive', 'Handwritten'],
    correctIndex: 1,
  },
  {
    id: 'r3',
    skill: 'reading',
    prompt: 'Passage: "Rather than replacing libraries, digital archives expand access for students living far from metropolitan campuses." The author’s attitude toward digital archives is:',
    options: ['Skeptical', 'Dismissive', 'Supportive', 'Indifferent'],
    correctIndex: 2,
  },
  // Writing
  {
    id: 'w1',
    skill: 'writing',
    prompt: 'Choose the grammatically correct sentence:',
    options: [
      'He do not likes waking up early.',
      'He does not like waking up early.',
      'He did not liked waking up early.',
      'He not like wake up early.',
    ],
    correctIndex: 1,
  },
  {
    id: 'w2',
    skill: 'writing',
    prompt: 'Which opening line fits a formal internship follow-up email best?',
    options: [
      'Hey, any update on my job?',
      'Dear Ms. Reddy, thank you for taking the time to speak with me on Tuesday regarding the summer internship.',
      'Tell me fast if I got selected.',
      'Respected sir/madam, kindly do the needful immediately.',
    ],
    correctIndex: 1,
  },
  {
    id: 'w3',
    skill: 'writing',
    prompt: 'Select the sentence with the clearest structure and punctuation:',
    options: [
      'Because it was raining heavily, the outdoor match was postponed to Sunday.',
      'Because it was raining heavily the outdoor match postponed Sunday.',
      'It was raining heavily because, postponed to Sunday the outdoor match.',
      'Outdoor match postponed Sunday, heavily raining because.',
    ],
    correctIndex: 0,
  },
];

export const LISTENING_LESSONS = [
  {
    id: 'lst-1',
    title: 'Railway Station Platform Change',
    category: 'Everyday conversation',
    level: 'Elementary',
    duration: '1 min',
    script:
      'Good evening, passengers. Please pay attention to the updated announcement. Train number 12704, the Falaknuma Express bound for Secunderabad, was scheduled to arrive on Platform 2 at 5:30 PM. Due to track maintenance, it will now arrive on Platform 5 at 5:45 PM. Senior citizens needing assistance may meet the help desk near the foot overbridge.',
    questions: [
      {
        q: 'Which platform will the train now arrive on?',
        options: ['Platform 2', 'Platform 4', 'Platform 5', 'Platform 1'],
        answer: 2,
      },
      {
        q: 'Why was the platform changed?',
        options: ['Heavy rainfall', 'Track maintenance', 'Crew shortage', 'Festival crowd'],
        answer: 1,
      },
    ],
  },
  {
    id: 'lst-2',
    title: 'First-Day Office Stand-up',
    category: 'Workplace audio',
    level: 'Intermediate',
    duration: '2 min',
    script:
      'Good morning, everyone. Yesterday I completed the onboarding guide and reviewed the customer support checklist. Today I will shadow Priya during two live calls so I can understand how ticket escalation works. I do not have any blockers right now, though I would appreciate access to the shared FAQ folder before lunch.',
    questions: [
      {
        q: 'What is the speaker planning to do today?',
        options: ['Rewrite the FAQ folder', 'Shadow Priya on two calls', 'Cancel onboarding', 'Deploy a new tool'],
        answer: 1,
      },
      {
        q: 'What resource did the speaker request?',
        options: ['A new laptop', 'Extra leave', 'Access to the shared FAQ folder', 'A private cabin'],
        answer: 2,
      },
    ],
  },
  {
    id: 'lst-3',
    title: 'The Banyan Tree Library',
    category: 'Story listening',
    level: 'Beginner',
    duration: '1 min',
    script:
      'Every Saturday morning, Meera placed a blue wooden crate under the banyan tree near the park gate. Inside were twelve storybooks wrapped in neat brown paper. Younger children sat on the grass while Meera read aloud, pausing to ask what they thought would happen next. Soon, neighbors began donating books of their own.',
    questions: [
      {
        q: 'Where did Meera place the blue wooden crate?',
        options: ['Inside a bus stop', 'Under the banyan tree', 'On a rooftop', 'Near a bakery'],
        answer: 1,
      },
      {
        q: 'How did the neighbors respond?',
        options: ['They moved the crate', 'They donated more books', 'They locked the gate', 'They bought tickets'],
        answer: 1,
      },
    ],
  },
];

export const SPEAKING_PROMPTS = [
  {
    id: 'spk-1',
    type: 'Self-introduction',
    level: 'Beginner',
    title: 'Introduce Yourself in 45 Seconds',
    prompt: 'Share your name, where you study or work, one hobby you enjoy, and one English goal you want to reach this month.',
    starter: 'Hello everyone! My name is ___. Currently, I am studying / working in ___. In my free time, I enjoy ___.',
  },
  {
    id: 'spk-2',
    type: 'Picture description',
    level: 'Elementary',
    title: 'Describe a Busy Morning Street',
    prompt: 'Imagine a sunlit neighborhood street with a tea stall, school bus, vegetable cart, and morning walkers. Describe what is happening in 4–5 connected sentences.',
    starter: 'In this morning scene, I can see a lively street where people are beginning their day...',
  },
  {
    id: 'spk-3',
    type: 'Mock interview',
    level: 'Intermediate',
    title: 'Tell Me About a Challenge You Solved',
    prompt: 'Use the Situation–Action–Result frame to explain a group project, exam hurdle, or workplace problem you handled well.',
    starter: 'One challenge I faced was ___. To solve it, I first ___. As a result, we achieved ___.',
  },
  {
    id: 'spk-4',
    type: 'Public speaking',
    level: 'Upper Intermediate',
    title: 'Should Schools Ban Smartphones in Class?',
    prompt: 'Deliver a 60-second balanced talk: state your position clearly, give two supporting reasons, and address one counterpoint.',
    starter: 'While smartphones offer quick access to reference tools, I believe classrooms benefit when...',
  },
];

export const READING_PASSAGES = [
  {
    id: 'rd-1-2',
    trackId: 'school-1-2',
    title: 'Mina and the Red Kite',
    category: 'Classes 1–2',
    level: 'Beginner',
    passage:
      'Today is Sunday. Mina goes to the green park with her dad. She holds a bright red kite in her hand. The wind blows softly across the grass.\n\nMina runs fast and the kite flies up into the blue sky. Two white birds fly near the kite. Mina smiles and waves at her dad. She loves playing outside with her family.',
    vocabulary: [
      { word: 'bright', meaning: 'Full of light or strong colour.' },
      { word: 'softly', meaning: 'Gently, not hard or loud.' },
      { word: 'waves', meaning: 'Moves a hand to say hello or goodbye.' },
    ],
    questions: [
      {
        q: 'What colour is Mina’s kite?',
        options: ['Blue', 'Red', 'Yellow', 'Black'],
        answer: 1,
      },
      {
        q: 'Who goes to the park with Mina?',
        options: ['Her teacher', 'Her neighbour', 'Her dad', 'Her friend'],
        answer: 2,
      },
    ],
  },
  {
    id: 'rd-3-5',
    trackId: 'school-3-5',
    title: 'The Honest Pencil Box',
    category: 'Classes 3–5',
    level: 'Elementary',
    passage:
      'During lunch break, Arjun found a blue pencil box near the classroom steps. Inside it were colour pencils, a sharpener, and a small sticker with the name Kavya. Arjun wanted to borrow the bright markers for his drawing homework, but he knew the box belonged to someone else.\n\nAfter the bell rang, he walked to the front desk and handed the box to his teacher. Later that afternoon, Kavya thanked Arjun with a big smile. Returning lost things quickly builds trust among classmates.',
    vocabulary: [
      { word: 'borrow', meaning: 'Use something for a short time and give it back.' },
      { word: 'belonged', meaning: 'Was owned by someone.' },
      { word: 'trust', meaning: 'Belief that a person is honest and reliable.' },
    ],
    questions: [
      {
        q: 'Where did Arjun find the blue pencil box?',
        options: ['In the library', 'Near the classroom steps', 'On the school bus', 'Under a tree'],
        answer: 1,
      },
      {
        q: 'What did Arjun do with the pencil box?',
        options: ['Kept the markers', 'Left it outside', 'Gave it to his teacher', 'Threw it away'],
        answer: 2,
      },
    ],
  },
  {
    id: 'rd-1',
    trackId: 'school-6-8',
    title: 'How Monsoon Clouds Form Over the Coast',
    category: 'Classes 6–8',
    level: 'Elementary',
    passage:
      'Every summer, warm air rises rapidly over the heated plains of India. As it moves upward, cooler air carrying moisture sweeps in from the Arabian Sea and the Bay of Bengal. When these moist winds climb the Western Ghats and other hills, they cool down and condense into dense rain clouds.\n\nFarmers watch the first showers closely because timely monsoon rain refills tanks, restores groundwater, and prepares the soil for sowing paddy and millets. Even cities depend on these seasonal winds to replenish reservoirs that supply drinking water through the dry months.',
    vocabulary: [
      { word: 'condense', meaning: 'Change from water vapor into tiny liquid droplets.' },
      { word: 'replenish', meaning: 'Fill something up again after it has been used.' },
      { word: 'moisture', meaning: 'Tiny drops of water present in the air or soil.' },
    ],
    questions: [
      {
        q: 'What causes moist sea air to cool and form clouds?',
        options: ['It stays below ground', 'It climbs hills and mountains', 'It mixes with dry sand', 'It freezes instantly'],
        answer: 1,
      },
      {
        q: 'Why do cities also rely on the monsoon?',
        options: ['To run wind turbines only', 'To refill drinking-water reservoirs', 'To stop summer winds', 'To cool roads permanently'],
        answer: 1,
      },
    ],
  },
  {
    id: 'rd-9-10',
    trackId: 'school-9-10',
    title: 'Why Quiet Libraries Still Matter Today',
    category: 'Classes 9–10',
    level: 'Intermediate',
    passage:
      'With textbooks, videos, and exam notes available on every phone, some students wonder why schools still invest in libraries. The answer lies in attention. On a phone, a single chapter competes with notifications, short videos, and chat messages that break concentration every few minutes.\n\nA library offers a calm space where reading becomes a shared habit. Students also discover books outside the syllabus—biographies, travel essays, and popular science—that sharpen vocabulary naturally and strengthen critical thinking for board exams and beyond.',
    vocabulary: [
      { word: 'concentration', meaning: 'Giving full, uninterrupted attention to one task.' },
      { word: 'syllabus', meaning: 'The official list of topics taught in a course.' },
      { word: 'sharpen', meaning: 'Make a skill stronger or clearer through practice.' },
    ],
    questions: [
      {
        q: 'What problem do phones create while studying according to the passage?',
        options: ['They make books heavier', 'Notifications break concentration', 'They remove exam topics', 'They block sunlight'],
        answer: 1,
      },
      {
        q: 'How do non-syllabus books help students?',
        options: ['They shorten school hours', 'They sharpen vocabulary and critical thinking', 'They replace all teachers', 'They guarantee zero homework'],
        answer: 1,
      },
    ],
  },
  {
    id: 'rd-11-12',
    trackId: 'school-11-12',
    title: 'Managing Attention in an Always-On World',
    category: 'Classes 11–12 / Intermediate',
    level: 'Upper Intermediate',
    passage:
      'Senior secondary students often equate productivity with staying awake late and juggling multiple open tabs. Yet cognitive research consistently shows that frequent task-switching drains working memory and produces shallow recall during examinations.\n\nHigh-performing learners instead structure their study day into deliberate blocks: forty-five minutes of single-task focus followed by a brief physical reset. When distraction is reduced deliberately, complex subjects become easier to synthesize and confidence grows without unnecessary burnout.',
    vocabulary: [
      { word: 'equate', meaning: 'Consider two things to be the same or equal.' },
      { word: 'deliberate', meaning: 'Done carefully and intentionally.' },
      { word: 'synthesize', meaning: 'Combine separate ideas into a coherent whole.' },
    ],
    questions: [
      {
        q: 'What is the main downside of frequent task-switching?',
        options: ['Better memory', 'Drains working memory and weakens recall', 'Longer breaks', 'Faster handwriting'],
        answer: 1,
      },
      {
        q: 'What study strategy does the author recommend?',
        options: ['Staying awake all night', 'Reading with notifications on', 'Single-task blocks with brief resets', 'Studying five subjects simultaneously'],
        answer: 2,
      },
    ],
  },
  {
    id: 'rd-2',
    trackId: 'ug-1-4',
    title: 'Why Clear Writing Beats Big Words',
    category: 'Undergraduate (UG)',
    level: 'Intermediate',
    passage:
      'Many graduates assume that formal English requires long, complicated sentences filled with rare vocabulary. In modern workplaces, the opposite is usually true. Managers, engineers, and customers read dozens of updates every morning; they value clarity and speed over decorative phrasing.\n\nA crisp email begins with the main request in the first two lines, breaks supporting facts into short paragraphs, and closes with a concrete next step and deadline. Replacing vague expressions like "kindly do the needful" with "please share the revised budget by Thursday 4 PM" prevents misunderstanding and builds immediate trust.',
    vocabulary: [
      { word: 'crisp', meaning: 'Short, sharp, and immediately easy to understand.' },
      { word: 'vague', meaning: 'Unclear or lacking specific detail.' },
      { word: 'concrete', meaning: 'Specific, clear, and measurable.' },
    ],
    questions: [
      {
        q: 'What should appear in the first two lines of a clear workplace email?',
        options: ['A long apology', 'The main request', 'Rare vocabulary words', 'Personal background'],
        answer: 1,
      },
      {
        q: 'Why is "please share the revised budget by Thursday 4 PM" stronger?',
        options: ['It sounds older', 'It is longer', 'It names an exact action and deadline', 'It avoids punctuation'],
        answer: 2,
      },
    ],
  },
  {
    id: 'rd-pg',
    trackId: 'pg',
    title: 'Weighing Evidence in Seminar Presentations',
    category: 'Postgraduate (PG)',
    level: 'Advanced',
    passage:
      'A persuasive postgraduate seminar does more than summarize five published papers chronologically. Strong researchers highlight where methodologies converge, acknowledge sample limitations candidly, and clarify why one finding should carry greater interpretive weight.\n\nDuring question-and-answer sessions, measured qualifiers—such as "within this cohort" or "pending replication"—demonstrate intellectual rigor far more effectively than sweeping claims. Precision protects credibility when faculty scrutinize your argument.',
    vocabulary: [
      { word: 'converge', meaning: 'Come together toward the same conclusion or point.' },
      { word: 'candidly', meaning: 'Openly and honestly, without hiding flaws.' },
      { word: 'scrutinize', meaning: 'Examine something closely and critically.' },
    ],
    questions: [
      {
        q: 'What distinguishes a strong seminar from a basic summary?',
        options: ['Reading slides word for word', 'Comparing methods and acknowledging limitations', 'Using sweeping absolute claims', 'Skipping Q&A'],
        answer: 1,
      },
      {
        q: 'Why are measured qualifiers valuable during Q&A?',
        options: ['They lengthen the talk', 'They demonstrate precision and protect credibility', 'They confuse examiners', 'They avoid referencing evidence'],
        answer: 1,
      },
    ],
  },
  {
    id: 'rd-career',
    trackId: 'career',
    title: 'Communicating Project Delays Calmly',
    category: 'Career & Professionals',
    level: 'Advanced',
    passage:
      'Unexpected blockers happen on nearly every workplace project. What separates reliable professionals from reactive ones is how early and clearly they communicate risk. Waiting until the deadline passes erodes stakeholder confidence far faster than an honest early heads-up.\n\nAn effective delay update covers three facts briefly: what changed, how it impacts the current milestone, and the exact recovery plan with a revised date. Framing the conversation around options keeps meetings constructive and solution-focused.',
    vocabulary: [
      { word: 'blocker', meaning: 'An obstacle preventing progress on a task.' },
      { word: 'stakeholder', meaning: 'A person with an interest in the project outcome.' },
      { word: 'constructive', meaning: 'Helpful and focused on finding practical solutions.' },
    ],
    questions: [
      {
        q: 'When should a professional communicate a project delay?',
        options: ['Only after the deadline passes', 'As soon as the risk becomes clear', 'During the annual review', 'Never in writing'],
        answer: 1,
      },
      {
        q: 'What keeps a delay discussion constructive?',
        options: ['Blaming another team', 'Hiding the revised date', 'Presenting clear impact and a recovery plan', 'Cancelling the meeting'],
        answer: 2,
      },
    ],
  },
];

export const WRITING_TASKS = [
  {
    id: 'wrt-1',
    type: 'Professional Email',
    level: 'Intermediate',
    title: 'Request a Deadline Extension',
    prompt: 'Write a polite 4–6 sentence email to your team lead or faculty advisor asking for a two-day extension on a project report due to illness, and state the exact new submission date.',
  },
  {
    id: 'wrt-2',
    type: 'Paragraph Writing',
    level: 'Elementary',
    title: 'My Favorite Local Place',
    prompt: 'Describe a park, library, market, or quiet café in your town. Include one sensory detail (sound, smell, or light) and explain why you like going there.',
  },
  {
    id: 'wrt-3',
    type: 'Formal Letter',
    level: 'Intermediate',
    title: 'Leave Application to Principal',
    prompt: 'Write a short, respectful leave application requesting two days of absence for a family event, promising to catch up on missed notes.',
  },
  {
    id: 'wrt-4',
    type: 'Essay',
    level: 'Upper Intermediate',
    title: 'Is AI Making Students Better Writers?',
    prompt: 'Write a balanced 150–250 word essay presenting one clear benefit, one risk of over-reliance, and a practical guideline for learners.',
  },
];

export const SIMULATOR_SCENARIOS = [
  { id: 'railway', label: 'Railway Station', role: 'Station Inquiry Officer', opener: 'Good afternoon! Welcome to the inquiry desk. Which train or platform are you looking for today?' },
  { id: 'restaurant', label: 'Restaurant', role: 'Friendly Server', opener: 'Welcome in! Here is your menu. Would you like to start with water or a hot filter coffee while you decide?' },
  { id: 'hospital', label: 'Hospital', role: 'Front-Desk Receptionist', opener: 'Hello, please have a seat. Are you here for a scheduled appointment or would you like to register as a new patient?' },
  { id: 'shopping', label: 'Shopping', role: 'Store Assistant', opener: 'Hi there! Looking for something specific today, like casual shirts, running shoes, or a gift?' },
  { id: 'classroom', label: 'Classroom', role: 'English Teacher', opener: 'Good morning! Before we begin chapter four, could you briefly remind the class what we read yesterday?' },
  { id: 'office', label: 'Office', role: 'Project Manager', opener: 'Thanks for joining the quick sync. How is the weekly presentation coming along, and do you need any help from the team?' },
  { id: 'interview', label: 'Job Interview', role: 'HR Interviewer', opener: 'Good morning, and thank you for applying. To start off, could you walk me through your background and why this role interests you?' },
];

export const PRONUNCIATION_DRILLS = [
  { id: 'pr-1', focus: 'Stress & Rhythm', sentence: 'I would appreciate a quick update before Friday afternoon.' },
  { id: 'pr-2', focus: 'V vs W Clarity', sentence: 'We visited five wonderful villages near the calm valley.' },
  { id: 'pr-3', focus: 'TH Sound Practice', sentence: 'I think three thoughtful students shared their theory thoroughly.' },
  { id: 'pr-4', focus: 'Interview Opening', sentence: 'Thank you for this opportunity to discuss my practical project experience.' },
];

export const DEBATE_TOPICS = [
  'Online classes can match in-person classrooms for communication skills',
  'School uniforms build focus and equality among students',
  'Four-day workweeks improve both productivity and employee wellbeing',
  'Regional-language foundations help students learn English faster',
];

export const STORYWORLD_THEMES = [
  { id: 'station', title: 'Mystery at the Heritage Railway Station', level: 'Elementary' },
  { id: 'cafe', title: 'The Bookshop Café Competition', level: 'Intermediate' },
  { id: 'startup', title: '48 Hours Before Demo Day', level: 'Upper Intermediate' },
];

export const DEFAULT_VOCAB_DECK = [
  { word: 'concise', meaning: 'Giving clear information in very few words.', example: 'Her concise answer impressed the entire panel.' },
  { word: 'resilient', meaning: 'Able to recover quickly from difficulties.', example: 'He stayed resilient after the first interview rejection.' },
  { word: 'articulate', meaning: 'Expressing thoughts clearly and fluently.', example: 'She is an articulate speaker during group debates.' },
  { word: 'collaborate', meaning: 'Work together with others on a shared goal.', example: 'Students collaborate on weekly reading summaries.' },
  { word: 'hesitate', meaning: 'Pause before saying or doing something out of uncertainty.', example: 'Do not hesitate to ask your tutor for examples.' },
];

export const DEMO_PROGRESS_SERIES = [
  { week: 'Week 1', listening: 42, speaking: 30, reading: 61, writing: 40 },
  { week: 'Week 2', listening: 48, speaking: 36, reading: 65, writing: 45 },
  { week: 'Week 3', listening: 55, speaking: 43, reading: 71, writing: 50 },
  { week: 'Week 4', listening: 62, speaking: 49, reading: 75, writing: 56 },
  { week: 'Week 5', listening: 68, speaking: 55, reading: 80, writing: 62 },
];

export const TEACHER_SAMPLE_CLASSES = [
  { id: 'cls-8a', name: 'Class 8 — Section A', students: 38, avgScore: 64, focusGap: 'Speaking', pendingSubmissions: 6 },
  { id: 'cls-9b', name: 'Class 9 — Section B', students: 35, avgScore: 69, focusGap: 'Writing', pendingSubmissions: 4 },
  { id: 'cls-11a', name: 'Intermediate 1st Year — MPC', students: 42, avgScore: 72, focusGap: 'Speaking', pendingSubmissions: 8 },
];

export const TEACHER_SAMPLE_STUDENTS = [
  { name: 'Ananya Reddy', className: 'Class 8 A', listening: 'Intermediate', speaking: 'Beginner', reading: 'Advanced', writing: 'Elementary', gapFlag: 'Speaking gap' },
  { name: 'Rohan Kulkarni', className: 'Class 8 A', listening: 'Elementary', speaking: 'Elementary', reading: 'Intermediate', writing: 'Beginner', gapFlag: 'Writing gap' },
  { name: 'Divya Krishnan', className: 'Class 9 B', listening: 'Upper Intermediate', speaking: 'Intermediate', reading: 'Advanced', writing: 'Intermediate', gapFlag: 'On track' },
  { name: 'Siddharth Rao', className: 'Class 9 B', listening: 'Intermediate', speaking: 'Beginner', reading: 'Intermediate', writing: 'Elementary', gapFlag: 'Speaking gap' },
  { name: 'Farha Begum', className: 'Intermediate 1st Yr', listening: 'Upper Intermediate', speaking: 'Upper Intermediate', reading: 'Advanced', writing: 'Upper Intermediate', gapFlag: 'On track' },
];

export const INSTITUTION_SAMPLE_DEPARTMENTS = [
  { name: 'English & Communication Lab', courses: 6, faculty: 5, learners: 310, avgLsrw: 71 },
  { name: 'Computer Science (UG)', courses: 4, faculty: 3, learners: 245, avgLsrw: 68 },
  { name: 'Electronics & ECE (UG)', courses: 4, faculty: 2, learners: 190, avgLsrw: 64 },
  { name: 'Business & Commerce', courses: 3, faculty: 2, learners: 155, avgLsrw: 74 },
];

export const SUPER_ADMIN_INSTITUTIONS = [
  { id: 'inst-1', name: 'Vidya Kiran High School', type: 'School', city: 'Hyderabad', learners: 620, status: 'Active' },
  { id: 'inst-2', name: 'Deccan Institute of Technology', type: 'College', city: 'Secunderabad', learners: 900, status: 'Active' },
  { id: 'inst-3', name: 'Sri Chaitanya Arts College', type: 'College', city: 'Vijayawada', learners: 480, status: 'Active' },
  { id: 'inst-4', name: 'Green Valley Public School', type: 'School', city: 'Bengaluru', learners: 540, status: 'Onboarding' },
];
