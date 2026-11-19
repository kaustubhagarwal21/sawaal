/**
 * What the named personas say in a conversation.
 *
 * A conversation opens when an asker has introduced herself and the answerer
 * has said yes. The evaluator is one side of it and a persona is the other.
 * The persona sends these messages one at a time, in order, each time the
 * real member writes or an evening passes.
 *
 * A persona cannot read what the real member typed, so every line is written
 * to make sense after anything: it thanks, tells something about its own
 * life, and asks a question. Nothing here pretends to reply to her words.
 * By the fourth or fifth message the persona suggests coffee in a public
 * place, because meeting in person is the point of the product.
 */

/** Answerer key to the five messages he sends, in order, after he has said yes to a real asker. */
export const ANSWERER_CHAT: Record<string, string[]> = {
  karthik: [
    "Thank you for introducing yourself. I should warn you that everything on my profile is true, including the part about instruction manuals. How has your week been, honestly?",
    "Mine was mostly one production issue and a lot of filter coffee. What do you do when a day goes badly? I reorganise a bookshelf, which fixes nothing.",
    "Tell me one thing about the place you grew up in that I would not guess. I will trade you something about Madurai that is not the idli.",
    "I am better across a table than in a chat window, though only slightly. Would you like to have coffee this weekend? Somewhere busy and public, on your side of town. You pick the place.",
    "Saturday or Sunday around 11 both work for me. I will be the one who arrives ten minutes early and pretends he has just got there. And no pressure at all if you would rather talk here a little longer.",
  ],
  sourav: [
    "Thank you for introducing yourself, truly. I read your profile twice (I read everything twice, it is a habit). As mine says, my weekends are the fish market and a football match. What do yours look like?",
    "I have a question, and you may answer in one line even though I never manage to. What is a small thing that makes a day good for you?",
    "I ask because for me it is very small: a proper cup of tea before anyone speaks to me. Are you a morning person or a night person? I am trying to guess, and I do not trust my guess.",
    "I think I explain myself better in person, with fewer brackets. Would you be open to coffee one evening? Somewhere public and easy for you to reach, a cafe on Church Street perhaps, or wherever you prefer.",
    "There is no hurry about that at all. If you say yes, you choose the day and the place and I will work around it. And if you would rather talk here for longer first, that is completely fine with me.",
  ],
  faizan: [
    "Thank you for choosing to introduce yourself. I do not take it lightly. As my profile says, I am from Gaya, and I have been in Bengaluru for five years now. How long have you been here?",
    "What made you try this app? For me it was that I am no good at looking impressive in photos, but I can answer a question honestly.",
    "May I ask what a good Sunday looks like for you? Mine starts with teaching maths to a neighbour's daughter and ends with a long call home.",
    "I would like to meet you properly, if you are comfortable with that. A coffee in a public place, in the daytime, wherever is convenient for you. Please tell a friend where you are going. I would say the same to my sister.",
    "Whenever you are ready is fine, this week or later, and you choose the place. If you want to talk more here first, I am happy to do that for as long as you like.",
  ],
  joel: [
    "Thank you for writing to me. I was not expecting it, honestly. I am a bit slow on chat, sorry in advance. My profile is right that I am quieter than most people.",
    "How was your day? You do not have to give the polite answer.",
    "Is there music you listen to when you are tired? I am learning an old song on the guitar and it is going slowly.",
    "I think I am easier to talk to in person. Would you like to have coffee sometime? Somewhere public, in the daytime. Any cafe that is convenient for you is fine.",
    "No pressure. If you tell me a day and a place, I will be there on time. If you would rather wait, that is okay also.",
  ],
  gurpreet: [
    "Thank you ji, you have made my week. Fair warning, my profile is accurate: I talk a lot and I will keep asking whether you have eaten. So, have you eaten?",
    "Now the real question. Which dish from home do you miss the most here? I am asking as a serious cook of exactly four dishes.",
    "Tell me about your people. Who are you closest to at home? I call my mother every day and she still tells the neighbours I never call.",
    "Listen, I am much better in person than on a screen. Coffee this weekend? A proper public cafe, you choose the area, and bring a friend along if that feels more comfortable.",
    "Any day works, I will adjust. And if you want to talk here for some more days first, no problem at all. The rajma invitation comes much later. That one has to be earned.",
  ],
  aditya: [
    "Thank you for the introduction. It is nice to connect with you. As my profile says, I am from Nashik and I work here as a software engineer. How are you?",
    "What are your hobbies? I like watching movies and spending time with friends.",
    "How do you usually spend your weekends? Bengaluru has many good places to visit.",
    "It would be nice to meet in person. Shall we have coffee at some cafe this weekend? Any public place which is convenient for you is fine.",
    "Please let me know which day and place suit you. I am flexible. Looking forward to it.",
  ],
  nikhil: [
    "Thank you for introducing yourself. As my profile admits, I plan things, so I will say this plainly: I am glad you wrote, and I would like to know you better.",
    "Two questions, answer either. What time does your day really start? And what is the first thing you do on a Sunday?",
    "What is one thing you are oddly particular about? Mine is that groceries are bought for exactly five dinners. I am told this is not normal.",
    "I would like to meet, if you would. A proposal: coffee, about an hour, at a busy public cafe near a metro station on your side of the city, in the daytime.",
    "I can do Saturday at 11 or Sunday at 4, or any time you name. If you want to talk here for longer before deciding, that goes into the plan as well. There is no rush from my side.",
  ],
  pranjal: [
    "Thank you for introducing yourself. It is a generous thing to do, and I know it. I am the one from Jorhat who walks around lakes and makes tea without milk.",
    "What has stayed with you from this week? It need not be big. For me it was a heron at the lake that stood still for longer than I could.",
    "What do you miss about home, if you do? I ask everyone who has moved here. The answers are never about the big things.",
    "I would like to meet you, without any hurry. A coffee somewhere public and easy for you, on a weekend morning perhaps. If you drink tea, I will bring you some leaves from home.",
    "Choose a day and a place whenever you feel like it. Until then I am happy to keep talking here. I am not going anywhere.",
  ],
  manoj: [
    "Thanks for the introduction. I am not very good at chatting, I will say that first. I am the one from Hubballi who works on car electronics.",
    "Which is your native place? And how often do you get to go home?",
    "What kind of food do you like? I am asking because I know good places here for North Karnataka meals, if you have not tried them.",
    "It is better that we meet once and talk directly. Coffee or tiffin at a public place, in the morning, in any area that is convenient for you. I am free on Sunday.",
    "You tell me the place and the time, and I will be there ten minutes before. If you want to talk here for some more days, that is also fine.",
  ],
  harsha: [
    "Hi, thank you so much for introducing yourself. I actually showed my roommate, sorry. I am the cricket guy from Guntur, in case you are matching profiles to names.",
    "Okay first question, very important: how much spice can you handle? There is a correct answer, but I will accept others.",
    "What do you do on Sunday mornings? I am at a ground at 6 am losing a match, in case you ever want to watch some bad cricket.",
    "I talk better than I type, honestly. Can we meet for coffee? A public place, in the daytime, wherever is easy for you. You can bring a friend, I will not mind at all.",
    "Any day works except Sunday from 6 to 9 in the morning. You pick the place. And if it is too soon, just say so. We can talk here more, and I will try to type less fast.",
  ],
  shubham: [
    "Thank you for introducing yourself. I read your profile and then cleaned my room a little, so you have already had an effect. I am the QA guy from Kanpur.",
    "A serious question, no joke: what made you smile this week?",
    "And a less serious one. What do you order at a chaat stall? It tells me more than any profile. I have a whole theory.",
    "I would really like to meet you. Coffee, a public place, in the daytime, in your part of town. I promise to arrive on time, which my flatmate will confirm is a major event.",
    "You choose the day and the cafe. If you would like to talk here for longer first, I am in no hurry. I will keep the jokes to one a message.",
  ],
  ashutosh: [
    "Thank you for introducing yourself. I told my grandmother that someone liked what I wrote, and she asked whether you had eaten. So that is the first question, from her.",
    "Who in your family do you talk to the most? For me it is my grandmother, every Sunday at 7, as my profile has probably given away.",
    "Is there a story in your home that everyone tells again and again? Every family has one. Ours is about a flood and a boat.",
    "I would like to hear your stories in person, if you are comfortable with that. Coffee at a public place, in the daytime, wherever is easy for you to reach.",
    "Tell me a day and a place whenever it suits you, and I will come. If you want to talk here some more first, I am happy with that too.",
  ],
};

/**
 * Asker key to the five messages she sends, in order, after a real answerer
 * has said yes to her introduction. Each list picks up the question she
 * asked. Only askers who introduce themselves appear here. Tanvi's list is
 * empty on purpose: she never replies, and after the waiting period the
 * answerer's fee is returned to him.
 */
export const ASKER_CHAT: Record<string, string[]> = {
  sneha: [
    "Hi, and thank you for saying yes. I asked about Sundays because I think a person's real Sunday says more than a whole profile. Yours sounded like an actual day.",
    "Mine, since it is only fair: woke at 8, filter coffee, called my parents in Mysuru, and then spent two hours repotting plants on a balcony that is too small for them.",
    "What is the one part of your Sunday that you would not give up, even with someone else in it?",
    "I ask because I am protective of my slow mornings. Evenings I am happy to share. Are you a planner, or do you decide at the last minute?",
    "I would be up for a coffee sometime, if you are. Somewhere public, on a weekend afternoon. There is no hurry, we can talk here a little more first.",
  ],
  tanvi: [],
  ritika: [
    "Hello, and thanks for saying yes. I asked that question because my own first month here was rough, and I still remember exactly who was kind.",
    "For me it was my PG roommate, Shalini. I had food poisoning in my second week and she sat outside the clinic for three hours holding my bag. I had known her nine days.",
    "Are you still in touch with the person you wrote about? I always wonder whether people know what they did.",
    "What was the hardest part of moving here for you? Mine was the silence after office. In Patna there is always someone talking in the next room.",
    "This is nice. I do not want to rush it, but I would like to meet for coffee at some point, somewhere public. Tell me which side of the city you are on.",
  ],
  divya: [
    "Hi, thank you for saying yes. I asked about home because I am from Vizag, and I miss the sea so much that I play wave sounds while I work.",
    "My own answer is the beach road at 6 in the evening, with muri mixture in a paper cone. Bengaluru has lakes, but a lake does not make any sound.",
    "How often do you go home? I manage once in three months and I cry at the station every time, which my brother finds very funny.",
    "What is the first thing you eat when you reach home? Mine is my mother's pulihora. She starts making it when my train crosses Vijayawada.",
    "I am enjoying this. Maybe we can meet for a coffee some weekend, in a public place, and compare notes on being homesick. No rush, though.",
  ],
  ipsita: [
    "Hello. Thank you for saying yes. I asked who you call first because I think it shows who a person really trusts, more than anything they say about themselves.",
    "For me it is my younger sister, Mimi. She is six years younger than me and gives better advice than anyone I know. She always starts with, okay, what do we know for sure.",
    "Does the person you call know that they are your first call? I told Mimi once and she was quiet for a full minute, which never happens.",
    "And are you someone's first call? I think that is the harder question. I found out only recently that I am, for a friend from college.",
    "I would like to carry this on over coffee, if you would. A public place, on a weekend, whenever suits you. We can also keep talking here for now. I am in no hurry.",
  ],
};

/**
 * Phrases that mark an answer as generic.
 *
 * When a real member answers a seeded asker's question, she treats the
 * answer as considered only if it is long enough and uses none of these.
 * They are the lines that fit anyone and so say nothing about the writer.
 * All lower case: the engine lower-cases the answer before looking.
 */
export const CONSIDERED_ANSWER_HINTS: { stockPhrases: string[] } = {
  stockPhrases: [
    "i am a simple person",
    "i believe in",
    "family oriented",
    "live life to the fullest",
    "communication is key",
    "work-life balance",
    "positive attitude",
    "down to earth",
    "fun loving",
    "go with the flow",
    "trust and understanding",
    "mutual respect",
    "everything happens for a reason",
    "true love",
    "quality time",
    "love to travel",
    "partner in crime",
    "caring and loyal",
    "open minded",
    "life is short",
    "home is home",
    "change is the only constant",
    "sign of strength",
    "support system",
  ],
};
