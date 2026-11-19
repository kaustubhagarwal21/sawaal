/**
 * What the named answerers write.
 *
 * When a real member posts a question, seeded answerers reply to it from this
 * bank, so that an evaluator trying the app alone still has eight answers to
 * read. Every answer was written by hand, in the voice of the man it belongs
 * to and consistent with his profile in `personas.ts`.
 *
 * The mix on each card is deliberate. Most answers name a person, a place, a
 * dish or a moment and could not be about anyone else. Two are pleasant and
 * empty (one of them marked as pasted in), and one runs on too long. Telling
 * those apart at a glance is what the product is for, so the weak answers
 * have to be as believable as the good ones. They move from man to man
 * between cards, except for Aditya, who is vague nearly everywhere.
 */

import type { AnswerTag } from "@/config/options";

export type BankAnswer = {
  text: string;
  /** How a careful reader would tag it. The same words an asker can tap on an answer. */
  quality: AnswerTag;
  /** True when the answer should be saved as pasted in, so the asker sees that note. */
  pasted?: boolean;
  /** What he says next if she asks a follow-up. Written to fit any of the ready-made follow-ups. */
  more: string;
};

/** Card id, then answerer key. Every card has an answer from every named answerer. */
export const ANSWER_BANK: Record<string, Record<string, BankAnswer>> = {
  // ------------------------------------------------------------------------
  // Walk me through your last Sunday, honestly, from waking up to going to sleep.
  "last-sunday": {
    karthik: {
      quality: "funny",
      text: "Woke at 10.40 and told myself it was 9. Filter coffee, then two hours fixing a shelf that is now worse. Lunch was curd rice at 4. Called Amma, lost at chess to Vignesh, and slept feeling productive for no reason.",
      more: "The shelf leans left now. Vignesh says it has character. I have ordered proper brackets, and this time I intend to read the instructions first, which is my real hobby anyway.",
    },
    sourav: {
      quality: "too_long",
      text: "To be accurate, I woke at 8.15 (the alarm was for 7, but that is a separate story). First tea, then the fish market in Marathahalli, because on Sunday the rohu comes in by 9 and after 10 you get what is left. I cooked macher jhol, done by 1.30. Then a nap that was meant to be twenty minutes. In the evening I watched the football, called my mother, ironed five shirts, slept at 11.",
      more: "The nap was two hours, I should admit. And the jhol needed more mustard oil. My mother said so on the video call just by looking at the colour. She was right, which is annoying.",
    },
    faizan: {
      quality: "specific",
      text: "Up at 7, because the building's water comes at 7.30. Washed clothes, then taught maths to our watchman's daughter Pinky for an hour, she has her boards this year. Biryani with flatmates, a nap, called Abbu at 8.",
      more: "Pinky is stuck on trigonometry, the same place I was stuck at her age. I draw the triangles on the back of old delivery bills. Last week she got 31 out of 40 and her father brought us tea.",
    },
    joel: {
      quality: "specific",
      text: "Nothing special. Woke at 9, washed my office shirts, played badminton with two PG mates at 11. Slept in the afternoon. In the evening I practised one song on the guitar for an hour and still got the bridge wrong.",
      more: "It is an old Malayalam song that my mother hums when she cooks. I play with headphones plugged into the amp, so nobody in the PG has heard it. Maybe that is for the best.",
    },
    gurpreet: {
      quality: "specific",
      text: "Sunday is rajma day. Up at 8, had forgotten to soak it, so the pressure cooker did overtime. Six people ate at our flat in Koramangala, two of whom I had never met. Mummy checked the tadka on video call at 5.",
      more: "The two strangers were my flatmate's cousins who had just moved here. Both left with a dabba. My mother says a guest who leaves empty-handed has not really been fed.",
    },
    aditya: {
      quality: "generic",
      pasted: true,
      text: "My last Sunday was a relaxing day. I woke up, had a healthy breakfast and spent quality time with friends. In the evening I watched a movie and prepared for the week ahead. I believe in balancing work and rest.",
      more: "I think Sundays are important to recharge. I like to keep a positive mindset and make the most of every day.",
    },
    nikhil: {
      quality: "specific",
      text: "Alarm at 6.15, 8 km around Cubbon Park, idli at the cart by the gate before 8. Then my Sunday sheet: laundry, groceries for exactly five dinners, bills. In the afternoon I slept through a film I had chosen myself.",
      more: "The sheet is a real spreadsheet, yes. One tab for the week's dinners and one for expenses. My friends laugh at it, and then ask me to split the trip costs because I am the only one who has the numbers.",
    },
    pranjal: {
      quality: "thoughtful",
      text: "I woke before the alarm, which happens more now. Made tea the way my father does, without milk. Walked around Kaikondrahalli lake till the joggers left. Then I read, cooked dal, and by evening the quiet was a bit much.",
      more: "Sunday evening is when the flat goes silent, both my flatmates are out, and I notice how far Jorhat is. I usually call my brother around 7. That mostly fixes it.",
    },
    manoj: {
      quality: "generic",
      text: "Sunday was normal only. Got up late, had breakfast, did some household work and took rest. In the evening I went out with friends for some time and came back. Nothing much to tell, it was a good day overall.",
      more: "I like simple Sundays like that. Some rest, some time with friends, and then I am ready for Monday.",
    },
    harsha: {
      quality: "specific",
      text: "Tennis-ball cricket at 6 am near Marathahalli bridge. I got out for 4 but took two catches, so I am counting it. Dosa with the team after, slept till 3, and did laundry at night because I had no clean shirt for Monday.",
      more: "We are called Bug Fixers XI and we have lost five in a row. The captain is my team lead from office, which makes dropping a catch a career risk. I still go every week.",
    },
    shubham: {
      quality: "funny",
      text: "Honest version: woke at 11.30, ordered poha, ate it at 1. I promised myself I would clean my room and instead watched four hours of a show about people cleaning houses. Tanmay made dinner. I did the dishes out of guilt.",
      more: "The room is still not clean. There is a chair in the corner that has not been used as a chair since March. I know exactly what is on it though, and I feel that should count.",
    },
    ashutosh: {
      quality: "specific",
      text: "Called Jejema at 7, like every Sunday. She asked if I had eaten before I could say hello. Then I tried her dalma, went to the Odia mess in BTM when mine failed, walked in Lalbagh, and wrote down three things she said.",
      more: "This week she said the trick with dalma is patience, and gave no further details. I keep a note on my phone of her lines. It has 140 entries now, mostly about food or about me getting thinner.",
    },
  },

  // ------------------------------------------------------------------------
  // What did you learn about money from the home you grew up in? Give me one real example.
  "money-home": {
    karthik: {
      quality: "funny",
      text: "My father runs a stationery shop and writes every sale in a long notebook, even one pencil. I learnt that money is mostly handwriting. I track my spending in an app now, and I am sure he could find a Rs 12 error in it.",
      more: "He did find one, actually. I showed him the app last year and he noticed an auto fare entered twice. He said nothing, tapped the screen once and went back to his notebook.",
    },
    sourav: {
      quality: "specific",
      text: "My father's pay from the steel plant came on the 7th. On the 8th my mother made seven envelopes: rent, school, milk, fish, electricity, LIC, and one marked 'sudden'. My bank account for emergencies is named exactly that.",
      more: "The 'sudden' envelope once paid for my cousin's hospital bill, and another time for a new mixer. She never borrowed from the fish envelope, though. Fish was fixed. That tells you about our house.",
    },
    faizan: {
      quality: "thoughtful",
      text: "Abbu has a tailoring shop. If a customer could not pay that month, he wrote it down and never reminded them. Most came back. I learnt that you can be careful with money and still not make a person feel small about it.",
      more: "One man paid after two years, with a box of sweets, and Abbu behaved as if it was nothing. We were not well off at all. He just thought that asking twice was worse than waiting.",
    },
    joel: {
      quality: "specific",
      text: "My mother is a nurse. She did extra night shifts for a year so I would not need a loan for first-year fees. She never told me. I found the duty roster later. Now I cannot spend on myself without doing some maths first.",
      more: "I worked it out once. It was about ninety extra nights. With my first bonus I sent her to Munnar with her sisters. My aunt says she complained about the cost for the whole trip.",
    },
    gurpreet: {
      quality: "specific",
      text: "Papa has a cycle-parts workshop in Ludhiana. House rule: the workers are paid first, on the 1st, even when customers pay us late. I once saw him borrow from my mama to do it. I pay my cook on the 1st, always.",
      more: "That month our own school fees were late and my sister and I were quite angry with him. Now I understand it. Those eight men had houses to run. I think of it every time the calendar says 1st.",
    },
    aditya: {
      quality: "generic",
      text: "I learnt that money should be respected and used wisely. My parents taught me the value of saving and not wasting money on unnecessary things. I believe in spending within limits and planning for the future.",
      more: "Money is important but it is not everything. I try to maintain a balance between saving and enjoying life.",
    },
    nikhil: {
      quality: "specific",
      text: "My father, a clerk in a cooperative bank, kept a diary of every rupee. In class 9 I wanted Rs 450 football shoes. He showed me that month's page and let me decide. I chose the Rs 280 pair. I still decide that way.",
      more: "He never said no to things. He showed the page and went quiet, which was worse. Now I do the same to myself with a spreadsheet. The shoes lasted two years, for the record.",
    },
    pranjal: {
      quality: "thoughtful",
      text: "My father kept the accounts of a tea garden, and at home he never discussed money in front of us. I took that for dignity. Later I saw it was also worry he carried alone. I learnt to say the number out loud to someone.",
      more: "When he retired I saw his passbook for the first time and understood a lot of quiet evenings. My brother and I now share a simple sheet of what we send home. It is easier when two people know.",
    },
    manoj: {
      quality: "specific",
      text: "My father was a bus conductor. Every night he counted the day's change on the floor, and one rupee short came out of his own pocket. So I learnt that small money is still money. I check every bill, even for tea.",
      more: "He worked the Hubballi to Belagavi route for many years. One night he was short by Rs 40 and sat quiet through dinner. Next day a passenger came to the depot and returned it. He still tells that story.",
    },
    harsha: {
      quality: "specific",
      text: "My mother ran a chit with eleven other women on our street in Guntur. Rs 2,000 each, every month, kept in a steel dabba. My engineering laptop came from her turn. Saving is easier when other people are watching.",
      more: "I have started the same thing with five friends from office, Rs 3,000 a month. The first turn went to a guy whose bike was stolen. My mother thinks it is the only smart thing I have done here.",
    },
    shubham: {
      quality: "generic",
      pasted: true,
      text: "Growing up in a middle-class family taught me the importance of financial discipline. I learnt to differentiate between needs and wants, to save regularly and to invest wisely. These values still guide my decisions.",
      more: "Financial planning is a journey. I am always trying to learn more about managing money in a better way.",
    },
    ashutosh: {
      quality: "too_long",
      text: "My Jejema kept money in three places: the steel almirah, a tin under the rice, and the knot of her saree. The knot was for us grandchildren, two rupees for the bus, five if we had exams. When I got my first job she untied it, gave me Rs 51, all in coins, and said now you tie your own knot. I did not understand then. I have a recurring deposit now, and in my head I call it the knot.",
      more: "The Rs 51 is in an old spectacles case in my cupboard. I never spent it. She asks about the deposit on calls, by the way, and she calls it 'your knot' too, so the name is official.",
    },
  },

  // ------------------------------------------------------------------------
  // What is the kindest thing someone did for you in your first month in this city?
  "first-month-here": {
    karthik: {
      quality: "specific",
      text: "My PG owner's wife noticed that I skipped dinner on chapati days. Without a word she started keeping rice aside for me, covered with a steel plate. It took me a week to realise that the plate was mine.",
      more: "I never thanked her properly. I just started washing the plate myself. When I moved out she gave it to me. It is in my kitchen in HSR now, and Vignesh is not allowed to use it.",
    },
    sourav: {
      quality: "specific",
      text: "A colleague, Prakash, saw me walking to office in the rain on my third day. He did not offer a lift once. He added me to his carpool for the whole month, and refused petrol money till my first pay had come.",
      more: "He also explained which buses go to ITPL and which only pretend to, and drew me a small map on a tissue. I kept that tissue in my wallet for a year, until it fell apart.",
    },
    faizan: {
      quality: "specific",
      text: "I arrived with one bag and a fever. Raju bhaiya, who sells chai outside my PG in BTM, sent up ginger tea for three days and would not take money. He said, pay when you can stand in the queue yourself.",
      more: "I still go to his stall, though I have moved two streets away. When my mother visited I took her there before anywhere else in the city. He gave her tea free as well, so the account is never settled.",
    },
    joel: {
      quality: "thoughtful",
      text: "I did not speak to anyone for the first two weeks. A senior on my floor, Anil chettan, started knocking at 8 every night and saying 'food', nothing else. We ate without talking much. It was exactly what I needed.",
      more: "He moved to Kochi last year. Before going he told me to knock for the new joiner in room 14. I do that now. Starting a conversation is hard for me, but 'food' is one word and I can manage it.",
    },
    gurpreet: {
      quality: "specific",
      text: "In my first week I locked myself out at 11 pm. Mrs Shetty next door did not just call a locksmith. She made me sit, gave me curd rice, and told the locksmith his rate was too high. I have fixed her wifi ever since.",
      more: "She still bargains for me. Last month it was the gas cylinder man. In return I take her rajma every other Sunday. She says it is too oily and then finishes it.",
    },
    aditya: {
      quality: "generic",
      pasted: true,
      text: "When I first moved here, everything was new and overwhelming. A colleague was very kind and helped me settle in. This experience taught me that small acts of kindness can make a big difference in someone's life.",
      more: "I am grateful to everyone who helped me in my early days. I try to help others in the same way whenever I can.",
    },
    nikhil: {
      quality: "generic",
      text: "People here were helpful when I shifted. My colleagues and roommates guided me about the area and the office. I think people in Bengaluru are generally friendly and supportive, so I adjusted quickly.",
      more: "Overall it was a smooth experience. I think if you are good to people, people are good to you.",
    },
    pranjal: {
      quality: "specific",
      text: "The auto driver who brought me from the station heard me struggling with the PG owner over the deposit. He stayed and argued it down by Rs 3,000 in Kannada. Then he charged me the meter fare. Only the meter.",
      more: "His name was Nagaraj. I read it off the permit behind his seat. I looked for that auto near the station for months and never found him, so I have learnt enough Kannada to do the same for someone else.",
    },
    manoj: {
      quality: "specific",
      text: "My cousin's landlord in Rajajinagar let me stay in the terrace room for a month without rent, till my first pay came. All he said was, do not let the tank overflow. I checked that tank as if it was my job.",
      more: "I still live in that building, on rent now, on the first floor. And I still switch off the motor at 6.40 every morning. He has never asked me to. I think that was the real agreement.",
    },
    harsha: {
      quality: "too_long",
      text: "Okay so in my first week I had no idea how anything worked here, I did not even know you have to tell the PG if you want dinner. There was this guy Sandeep in the next room, he is from Vizag, he heard me speaking Telugu on the phone and just walked in and said come. He took me to an Andhra mess, showed me which bus goes to my office and gave me his spare charger. All in one evening.",
      more: "Sandeep is also the reason I joined the cricket team. He bowls left arm and thinks he is very fast. We still go to that same mess every Friday, and he still orders for me without asking.",
    },
    shubham: {
      quality: "funny",
      text: "My flatmate Tanmay, whom I had known for six days, watched me try to make dal in the cooker without water. He said nothing, turned off the gas, and cooked for both of us for the whole month. The kindness was the silence.",
      more: "He did tell everyone eventually, at my birthday, with actions. But for that first month he let me believe the cooker was faulty. I think that is what friendship is: a delay before the insult.",
    },
    ashutosh: {
      quality: "specific",
      text: "An uncle at the Odia mess in BTM heard my accent and asked which sahi in Cuttack. Every Sunday that month he kept a plate of pakhala aside for me without my asking. I cried a little into the first one, to be honest.",
      more: "His name is Mr Behera and he has been here since 1998. When I told Jejema on the phone, she asked for his full family details. She now sends him her regards through me every single week.",
    },
  },

  // ------------------------------------------------------------------------
  // I get an offer I really want in another city. You are happy where you are. What do you say to me that evening?
  "other-city": {
    karthik: {
      quality: "funny",
      text: "First I say take it, and I mean it. Then I go quiet and reorganise the bookshelf, which is how you will know I am upset. By dinner I am checking whether my company has an office there. Sulking and planning at once.",
      more: "I have moved once already, from Madurai, with two bags and a pressure cooker. I complained for six months and now I defend this city's traffic to outsiders. I would come round, slowly and with commentary.",
    },
    sourav: {
      quality: "too_long",
      text: "The first thing I would say is congratulations, and I would ask about the role properly (the team, the manager, the growth, not only the title). Then I would tell you the truth: I like my life here, my team, my fish seller, all of it, and moving is not small for me. But I know what it is to want an offer badly. So I would say take it, and give me three months to see about a transfer.",
      more: "My father stayed in one plant for thirty-one years, and my mother gave up a teaching post in Asansol for it. Nobody asked her what she wanted that evening. I would rather be slow and honest than quick and generous.",
    },
    faizan: {
      quality: "thoughtful",
      text: "I would say go, and I would not pretend it is easy for me. My sister turned down a job in Delhi because of family and still talks about it eight years later. I do not want to be the reason for that kind of sentence.",
      more: "She never blames anyone, which makes it harder to hear. She just says 'that Delhi thing' sometimes while cooking. So for me this is settled before the question comes. We work out the distance after you say yes to them.",
    },
    joel: {
      quality: "thoughtful",
      text: "I would probably be quiet first. That is not a no, I just take time. Then I would say you should go. And I would ask if I can come there one weekend a month, and see how I feel about the city before promising more.",
      more: "I am not good at big answers on the same evening. But I have noticed that I come round to the right thing by morning. I would tell you that too, so that you do not read the silence wrongly.",
    },
    gurpreet: {
      quality: "specific",
      text: "I would say: tonight we order your favourite food, and you are taking that job. Tomorrow I admit that I love it here and it will pinch. My parents did Ludhiana and Dubai for four years. It is hard. It is not the end.",
      more: "Papa worked in Dubai from when I was nine till I was thirteen, to pay for the workshop. He called every Friday at 8 and my mother put the phone on speaker at dinner. Distance does not scare me. Silence does.",
    },
    aditya: {
      quality: "generic",
      text: "I would be very happy for you and support your decision fully. I believe partners should encourage each other to grow. Distance does not matter when there is trust and understanding between two people.",
      more: "Career is important for both partners. With good communication, any challenge can be managed.",
    },
    nikhil: {
      quality: "thoughtful",
      text: "That evening I only listen and celebrate. Next morning I would ask for one week, and in it I would actually check: a transfer in my company, rents there, how often the flights run. I cannot promise before I have looked.",
      more: "When I chose this job over one in Hyderabad, near home, I made a two-column list, and my mother was hurt to find she was a line item. I learnt to do the listening first and the list in private.",
    },
    pranjal: {
      quality: "thoughtful",
      text: "I would say go. I left Jorhat at 22 for a job my mother did not want me to take, and nobody stopped me. I cannot be the person who stops someone else. What I would ask is that we decide for how long, not only whether.",
      more: "My mother packed my bag herself and did not come to the station. I understood both things only later. Open-ended distance is what wears people down, I have seen it with friends. A date on the calendar helps.",
    },
    manoj: {
      quality: "specific",
      text: "Truthfully, I am settled here, and my parents are one night bus away in Hubballi, which matters to me. But you should take it. Then we see for one year. I do not say big lines. I will just turn up on the weekends.",
      more: "Every second Saturday I already take the night bus to Hubballi and come back on Sunday night. So travelling for people is not new for me. One more route I can manage.",
    },
    harsha: {
      quality: "generic",
      pasted: true,
      text: "I would tell you that your dreams matter to me as much as my own. A strong relationship is built on mutual support and sacrifice. We would find a way to make it work, because true love knows no distance.",
      more: "I think that if two people are meant to be together, they will overcome every obstacle.",
    },
    shubham: {
      quality: "specific",
      text: "My first reaction would be a bad joke, because that is what I do when I am scared. Then I would say take it. I test software, and there is software in every city. Telling my flatmate of four years is the hard part.",
      more: "Tanmay would take it worse than me. But I left Kanpur for a job without thinking twice, and moving for a person seems a better reason than that was.",
    },
    ashutosh: {
      quality: "specific",
      text: "I would say go, and then ask you to tell me everything till late: the team, the office, all of it. When my cousin Lipi took a job in Pune, my uncle did not speak to her for a month. I saw what that did to her.",
      more: "Lipi is doing very well now, and my uncle shows her photo to everyone. But during that one month she called me every night. I do not want to be anybody's uncle in that story.",
    },
  },

  // ------------------------------------------------------------------------
  // The last time something went properly wrong, who did you call first, and why them?
  "who-you-call": {
    karthik: {
      quality: "thoughtful",
      text: "In March my bad config took order tracking down for forty minutes. I called my sister Kavya, who knows nothing about software. She said, 'Did anyone die? Then eat something.' That is why her. She resizes things.",
      more: "Then she asked what I had eaten, and I had to admit it was two biscuits. She stayed on the phone while I ordered food. The incident report took three days. The call took four minutes and did more.",
    },
    sourav: {
      quality: "generic",
      pasted: true,
      text: "Whenever I face a difficult situation, I reach out to my close family and friends. They provide me with emotional support and valuable advice. A strong support system is essential for overcoming challenges in life.",
      more: "I feel lucky to have such people around me. Their guidance helps me stay calm and focused.",
    },
    faizan: {
      quality: "specific",
      text: "In January Abbu was in hospital in Gaya and I was stuck here without a train ticket. I called my flatmate Dev at his office. He booked me a flight on his card and drove me to the airport. He decides fast. I do not.",
      more: "I paid him back in two parts and he was annoyed that I kept count. Abbu was home in six days. When he heard the story he asked for Dev's number, and now the two of them discuss cricket without me.",
    },
    joel: {
      quality: "specific",
      text: "In July my laptop was stolen on a bus, with three months of a personal project on it. I called my mother first. Not for advice. After twenty years of hospital night shifts, nothing I say makes her voice change.",
      more: "She asked if I was hurt. Then she told me to file the complaint and eat dinner, in that order. I rebuilt most of the project in six weeks. I back everything up now, twice.",
    },
    gurpreet: {
      quality: "too_long",
      text: "Last August my bike skidded near Silk Board in the rain. Nothing serious, but my knee was open and the bike would not start. I called my flatmate Harman before my parents, because if my mother hears 'accident' she is on a train before I finish the sentence. Harman came in twenty minutes by auto, took me for stitches, pushed the bike to a garage and told my mother it was a scratch.",
      more: "Seven stitches. My mother found out four months later at a family wedding, when I wore shorts. She did not speak to Harman for a day, and then sent him pinni for keeping her son alive.",
    },
    aditya: {
      quality: "generic",
      text: "When something goes wrong, I usually call my parents first. They have always been there for me and give the best advice. I think family is the most important support in any difficult time.",
      more: "My parents understand me well. Talking to them always makes me feel better.",
    },
    nikhil: {
      quality: "specific",
      text: "In June my landlord gave me fifteen days' notice, mid-release. I called my college friend Rakesh, because he never says 'it will be fine'. He said, send me your budget. By night we had six flats on a shared sheet.",
      more: "We saw four of the six that weekend and I took the second, in Domlur. Rakesh rated every flat out of ten for water pressure, which I had not even thought of. He is that kind of friend.",
    },
    pranjal: {
      quality: "thoughtful",
      text: "My father had a fall last winter and I was 3,000 km away. I called my elder brother in Guwahati, who was hardly nearer. I think I called him because he is the one person I need not be calm in front of.",
      more: "He let me talk for ten minutes and then said, I am already in the car. He had left before I called. Father walks with a stick now and complains about it, which we take as a good sign.",
    },
    manoj: {
      quality: "specific",
      text: "My bike was towed from outside a hospital while I had taken my cousin in for an X-ray. I called my father. Not because he could do anything from Hubballi. He only asks 'what is the next step', and then I can think.",
      more: "The next step was the traffic station in Rajajinagar and a fine of Rs 1,100. He stayed on the call till I had the receipt. After thirty years of bus depots, he knows how counters work.",
    },
    harsha: {
      quality: "specific",
      text: "I failed the first round of my probation review and was sure I would be fired. At 1 am I called Sandeep from the next room in my PG, because he had failed his once and had told me the whole story in my first month.",
      more: "He came over with two cups of tea from the all-night stall and made me write down exactly what the manager had said. It was three points, not thirty. I cleared the second round six weeks later.",
    },
    shubham: {
      quality: "funny",
      text: "I locked myself out on our balcony at 7 am, wet hair, one slipper, client demo at 9. I called Tanmay at the gym, because he had the only other key and would come first and laugh later. He did laugh later. For a week.",
      more: "The aunty next door saw everything and now greets me very formally. I joined the demo with wet hair and nobody asked. Tanmay has since made a spare key, and a small speech about it.",
    },
    ashutosh: {
      quality: "specific",
      text: "Last monsoon the water entered our lane in Cuttack and my parents' phones were off. I called Mr Das next door, who is 70. He has only a small keypad phone, but he will walk across and hold it to my mother's ear.",
      more: "He did exactly that. Then he gave me a full report of the water level, step by step, like commentary. Everyone was fine. I recharge his phone from here every month, and he pretends not to know who does it.",
    },
  },

  // ------------------------------------------------------------------------
  // Your parents and I disagree about something that matters to me. What do you actually do?
  "parents-disagree": {
    karthik: {
      quality: "funny",
      text: "My parents hated that I left a big company for a small one. I did not argue. I let Appa visit the office and inspect the coffee machine. So I would not be your lawyer. I would set up the meeting and back you in it.",
      more: "For a year he approved of the coffee machine and nothing else. Then the company gave me a small award and he laminated the email. They move slowly, but they do move, and I have learnt not to push the pace.",
    },
    sourav: {
      quality: "too_long",
      text: "I will give a real example, because otherwise these are only nice words. My mother wanted me to come back and take a job in Kolkata, and my sister-in-law was blamed for giving me ideas. I told my mother in front of everyone (which was maybe not wise) that the idea was mine. So with you, first I find out whether I actually agree with you. If I do, I say so to them myself, in my own voice.",
      more: "My mother did not speak to me properly for about two weeks. Then she started sending fish recipes again, which is how she ends a fight. I would rather take two weeks of that than let someone else stand in the line of fire.",
    },
    faizan: {
      quality: "thoughtful",
      text: "When my sister wanted to keep working after marriage, Abbu was against it. I did not fight him at dinner. I sat with him alone at the shop for many evenings. If it matters to you, I do the same. I take it to them myself.",
      more: "It took about two months of evenings. He agreed in the end, and now he tells customers that his daughter is a bank officer. I think he needed to change his mind without an audience.",
    },
    joel: {
      quality: "thoughtful",
      text: "I am not good at arguments. When my father wanted me to stay in Kerala, I wrote him a long message, because I say things better in writing. Then I called. So probably that. I would write to them, and show you first.",
      more: "My mother says he read it twice. His reply was only 'ok come home for lunch Sunday'. In my family that is a full agreement. I still have the message saved.",
    },
    gurpreet: {
      quality: "generic",
      text: "I respect my parents a lot, but I also feel my partner should be respected equally. I would sit with everyone and try to make both sides understand each other. With love and patience every family problem can be solved.",
      more: "Family is everything to me. I am sure that with open hearts, both sides will adjust.",
    },
    aditya: {
      quality: "generic",
      pasted: true,
      text: "In such a situation, I would listen to both sides carefully and try to find a middle path. I believe communication is key in any relationship. I would make sure both my parents and my partner feel heard and respected.",
      more: "Every family has disagreements. The important thing is to handle them with maturity and mutual respect.",
    },
    nikhil: {
      quality: "thoughtful",
      text: "First I would work out, alone, whether I agree with you or them. Pretending is how these things rot. When my parents wanted me nearer home, I showed them my actual five-year plan. Facts calmed them more than feelings.",
      more: "The plan had a line saying I would visit Warangal every six weeks, and I have kept to it, 14 visits so far. They stopped asking when I would move back at around visit number five.",
    },
    pranjal: {
      quality: "specific",
      text: "My mother was upset that my brother's wife kept her surname. My brother stayed neutral and it dragged on for a year. I saw what neutral costs. I would tell my parents where I stand, once, and keep visiting as normal.",
      more: "No argument ended it. One winter my sister-in-law and my mother ended up making pitha together, and the subject lost its heat. But that year was hard on her, and my brother knows it.",
    },
    manoj: {
      quality: "specific",
      text: "Honestly, my parents' word is big for me. But when they wanted me to leave Bengaluru and join my uncle's dealership, I said no and went home every month till they were okay with it. I do not shout. I just do not move.",
      more: "It took about eight months. My father never said I was right. He started telling relatives that his son makes parts for cars, and I understood. That is how things get settled in our house.",
    },
    harsha: {
      quality: "specific",
      text: "Real one: my mother did not want me to buy a bike. I bought it and hid it from her for two months. That was the wrong way. The hiding hurt her more than the bike did. So now I say it straight, on the same day.",
      more: "She found out from a photo my cousin posted. She did not shout. She said 'okay', and that was worse. When I went home I took her for a ride. She held on very tight, said nothing, and then asked to go again.",
    },
    shubham: {
      quality: "specific",
      text: "My parents think I should have stayed in Kanpur. For a year every call began with that. What worked was calling daily for five minutes instead of weekly for an hour. So: I stay on your side, and call them more.",
      more: "Five minutes is too short for a lecture. That was the discovery. Now my mother tells me what she cooked, and my father asks about the weather here as if he is planning a visit. He has not visited.",
    },
    ashutosh: {
      quality: "thoughtful",
      text: "When my parents and my cousin fought over her job in Pune, it was Jejema who told them, 'she is not asking you, she is telling you'. I learnt from her that the side to take is the side of whoever's life it is.",
      more: "She said it while cutting vegetables and did not even look up. My uncle had no reply. I do not have her authority yet, but I can borrow the sentence.",
    },
  },

  // ------------------------------------------------------------------------
  // What is one thing you do for the people you live with that nobody asked you to do?
  "unasked-chore": {
    karthik: {
      quality: "funny",
      text: "I refill the water bottles and put them back in the fridge every night. Vignesh has lived with me for two years and believes the fridge does this by itself. I have decided not to tell him. It is my longest-running joke.",
      more: "Last month I was in Madurai for a week, and he texted me that the fridge had 'stopped cooling water'. I have saved that message. I may read it out at his wedding.",
    },
    sourav: {
      quality: "specific",
      text: "I keep one folder, a physical one, with the rent agreement, every electricity bill, the gas book and the numbers of the plumber and the electrician. When the geyser died, both flatmates came straight to the folder.",
      more: "The folder has coloured tabs, I will be honest. They laughed at the tabs. Then our last landlord tried to hold back part of the deposit, and the tabs won that argument in ten minutes.",
    },
    faizan: {
      quality: "specific",
      text: "I wake first, so I fill the drinking-water cans when the supply comes at 7.30 and put the milk on to boil before the others are up. At home Ammi did this before anyone woke. I never noticed it until I lived without her.",
      more: "In my first week here I woke up to no boiled milk and no water, and I actually stood there confused. I called her that day. She laughed for a long time and then explained the timing to me.",
    },
    joel: {
      quality: "specific",
      text: "The shoe rack at our PG door is always a mess. I put everyone's shoes in pairs when I come back at night. I do not know if anyone has noticed. I think one person has, because his are now always already paired.",
      more: "It is room 9, I think. We have never spoken about it. I like it that way. It is a small conversation without having to talk.",
    },
    gurpreet: {
      quality: "specific",
      text: "I cook dinner for whoever is home, every night that I am home. Nobody asked. In our house in Ludhiana nobody ate alone, even the electrician got a plate. My three flatmates and I have eaten together for two years.",
      more: "My quantities are a known problem. I make rajma for four and it feeds nine. The security guard downstairs gets a dabba most Sundays, and now he tells me when the gas cylinder truck has come.",
    },
    aditya: {
      quality: "generic",
      text: "I always try to help the people I live with in whatever way I can. I keep the house clean and help with daily tasks without being asked. I believe in sharing responsibilities and being a supportive person.",
      more: "Small things matter in living together. I like to do my part and maintain a good atmosphere at home.",
    },
    nikhil: {
      quality: "specific",
      text: "I track the gas cylinder. Booking date, delivery date, days it lasted. We have not run out in the middle of cooking since 2023. I also replace the bathroom bulb before it goes, because I know it lasts about five months.",
      more: "My flatmate Sumanth found the cylinder sheet once and was a little scared of me for a day. Then the neighbours ran out during a dinner and borrowed our spare, and now he defends the sheet to guests.",
    },
    pranjal: {
      quality: "specific",
      text: "I make the morning tea for my two flatmates, in a pot, with leaves my father sends from Jorhat. They used to drink tea-bag tea standing up. Now the three of us sit for ten minutes at 7.30. Nobody asked for it.",
      more: "The leaves come in a cloth bag every three months, with a note on how long to steep them. One flatmate now carries a flask of it to office. My father asks after 'his customers' on every call.",
    },
    manoj: {
      quality: "specific",
      text: "I stay with my cousin. Every night, if his bike's petrol is below half, I fill it, because he leaves at 5.30 for the factory shift and the bunk is not open then. He has never thanked me. I have never mentioned it.",
      more: "He does the same kind of thing, to be fair. Some mornings my shoes are polished and I know it was not me. Nobody says anything in our house. It is understood.",
    },
    harsha: {
      quality: "too_long",
      text: "So we are three in my PG room and nobody ever took the dustbin down, it would stay till it became a science project. I started taking it down on my way to office, nobody asked. Then I also started collecting everyone's parcels from security, because the guard was getting irritated. Now the guard calls me 'room 204 manager'. I do not know how to stop, and honestly I do not want to.",
      more: "The guard, Basavaraj anna, now saves the sports page of the newspaper for me in return. And my roommates have started leaving their laundry bags near the door, hopefully. That part I am ignoring.",
    },
    shubham: {
      quality: "specific",
      text: "I am messy, I will not pretend. But I stay up for whoever is coming home late. Tanmay's airport cab reaches at 2 am twice a month. I am awake, the door is open, tea is made. My mother did the same for my father.",
      more: "My father worked late at a printing press, and she never once slept before he came in. As a kid I thought it was a waste of sleep. Now I am at the door at 2 am with tea, and I get it.",
    },
    ashutosh: {
      quality: "generic",
      pasted: true,
      text: "I believe that a home runs on small gestures. I take care of little things around the house and check in on everyone's wellbeing. Being considerate and attentive is the best gift we can give to those we live with.",
      more: "I try to be the kind of person who makes others feel comfortable. It gives me happiness to see people around me at ease.",
    },
  },

  // ------------------------------------------------------------------------
  // What would your flatmate or closest friend say is the hardest thing about living with you?
  "hard-to-live-with": {
    karthik: {
      quality: "funny",
      text: "Vignesh says I narrate. The news, the dal, his chess openings, the neighbour's parking. He once sat wearing headphones with nothing playing. I asked him for this answer and that is the story he chose, so it must be true.",
      more: "He also wants it on record that I read the rent agreement aloud before we signed it, all eleven pages. The landlord left the room. I maintain that clause 7 was worth it.",
    },
    sourav: {
      quality: "thoughtful",
      text: "My friend Arnab says I cannot give a short answer, and that I keep explaining after people have agreed. He is right. I think I am afraid of being misunderstood, so I over-build the bridge. I am learning to stop at yes.",
      more: "He timed me once. I took four minutes to say that I preferred the other restaurant. There were reasons. But people stop asking your opinion if it costs them four minutes, and that got to me.",
    },
    faizan: {
      quality: "specific",
      text: "My flatmate Dev says I go silent when I am upset and then act normal, and he has to guess for two days. Last month it was him finishing my leftover biryani. He is right. I should have said 'that was mine' on day one.",
      more: "When he finally worked it out he bought me a full biryani, which made me feel worse. We have a rule now: I get one sentence, said within one hour. It is harder than it sounds.",
    },
    joel: {
      quality: "specific",
      text: "I asked my roommate Vishnu. He said, 'You say fine when it is not fine, and you leave the room instead of fighting.' Also that I practise the same eight bars of a song for a week. The first one is the hard one, I think.",
      more: "He is right about leaving the room. I need about twenty minutes alone and then I can talk properly. I have started saying 'twenty minutes' out loud before I go, so that it does not look like walking off.",
    },
    gurpreet: {
      quality: "funny",
      text: "Volume. I sing while cooking and talk on the phone as if the other person is in Ludhiana, which they are. Harman says living with me is like living next to a wedding. I also follow people to their rooms with a plate.",
      more: "The singing is old Punjabi songs, and only the first two lines of each, because that is all I know. Harman has learnt them against his will. He sang one in the shower last week, so who is the problem now.",
    },
    aditya: {
      quality: "generic",
      pasted: true,
      text: "I think the hardest thing about living with me is that I am a perfectionist and sometimes I care too much about others. I always put the needs of others before my own, which can be difficult for people to understand.",
      more: "But I am working on it. I believe every weakness can be turned into a strength with the right attitude.",
    },
    nikhil: {
      quality: "specific",
      text: "Sumanth would say the dishwashing rota. I made one in our second week, with initials, and I notice when it slips. Once he did my turn for me. I thanked him, and then I corrected the sheet. I know how that sounds.",
      more: "In my defence, I have relaxed it. Weekends are a free zone now. But on weekdays I feel a small physical discomfort when the sheet is wrong, and he can see it on my face.",
    },
    pranjal: {
      quality: "generic",
      text: "I think my friends would say that I am a bit reserved and take time to open up. I like my own space sometimes. But once I am comfortable with a person I am very caring and loyal, so it balances out.",
      more: "Everyone has some habits. I try to be aware of mine and adjust with the people around me.",
    },
    manoj: {
      quality: "specific",
      text: "My cousin says I cannot sit if something is broken. If a tap drips I will open it at 10 pm with a spanner. Last week I opened the mixer while he slept off a night shift. He says, let a thing stay broken till morning.",
      more: "The mixer works now, I want to say that. But he had slept only three hours and did not speak to me till evening. I have promised no repairs between 9 at night and 9 in the morning. It is difficult.",
    },
    harsha: {
      quality: "specific",
      text: "My roommates will say I talk to my mother on the phone at full volume at 6.30 every morning, in Telugu, and they now know all the news of our street in Guntur. One of them asked me how the neighbour's wedding went.",
      more: "It went well, I told him. I have tried taking the call on the stairs, but the echo is worse. My mother also talks loudly, so even with earphones they can hear her side.",
    },
    shubham: {
      quality: "too_long",
      text: "I asked Tanmay and he sent a two-minute voice note, so this is the summary. One, the chair in my room with the clothes on it, which he calls our third flatmate. Two, I say 'five minutes' and take forty. Three, and he said this is the real one, I joke whenever something serious comes up, and he has to wait for my third attempt for a straight answer. I did not joke when I heard that.",
      more: "He is right about the third one. I even did it at my grandfather's funeral. I am trying now to say the straight thing first and keep the joke for after. About the chair I make no promises.",
    },
    ashutosh: {
      quality: "specific",
      text: "My flatmate Biswajit says I am on the phone with home too much. Jejema at 7, my parents at 9, and every hour if there is a cyclone warning. He says half of me never left Cuttack. I do not fully disagree with him.",
      more: "He counted once: eleven calls in a day, when the river was rising. But he is from Balasore, and he calls home too. He just does it from the balcony so that nobody can count.",
    },
  },

  // ------------------------------------------------------------------------
  // Tell me about one dish you can cook properly. Who taught you, and when did you last make it?
  "one-dish": {
    karthik: {
      quality: "funny",
      text: "Lemon rice. My mother taught me on a video call in 2020, visibly losing faith. The secret is to fry the peanuts longer than feels safe. I made it on Thursday. The one thing I cook that Vignesh eats without questions.",
      more: "My sambar, on the other hand, he calls 'the brown situation'. I have accepted that I have a range of one. It is a good one, though, and it survives a train journey.",
    },
    sourav: {
      quality: "specific",
      text: "Macher jhol, the thin everyday kind, not the restaurant kind. My mother taught me the summer I left: nigella seeds first, never onion, potatoes cut long. I made it last Sunday. My fish seller saves me the tail piece.",
      more: "She made me cook it eleven times before she let me leave Durgapur, and wrote the recipe in Bengali on the back of a calendar page. It is taped inside my kitchen cupboard door.",
    },
    faizan: {
      quality: "specific",
      text: "Soft khichdi with moong dal and a lot of ghee on top. Ammi taught me over the phone in my first month, when I had fever. I made it nine days ago for Dev's stomach upset. Sick-people food, and I am proud of it.",
      more: "She made me keep the phone next to the cooker so that she could count the whistles herself. Three. I have tried four and she is right, it turns to paste. Dev asked for it again once he was well, which is the real review.",
    },
    joel: {
      quality: "generic",
      text: "I can cook some basic dishes like rice and curry. I learnt from watching my mother at home. I cook sometimes when I get time on weekends. I think cooking is a useful skill and I am trying to improve.",
      more: "I am not an expert but I can manage. I would like to learn more dishes slowly.",
    },
    gurpreet: {
      quality: "too_long",
      text: "Rajma, and I will fight anyone on this. My mother taught me before I left Ludhiana, and her one rule is that the masala cooks till the oil leaves the sides, however hungry people are. Onion, then ginger and garlic, then tomato, then you wait, and then you wait more. She couriers me rajma every three months because she does not trust shops here. I made it last Sunday for six people.",
      more: "The courier also has a steel dabba of her garam masala, with the date written on tape. She says shop masala is dust with a label. When the dabba is half empty I get nervous and call her.",
    },
    aditya: {
      quality: "specific",
      text: "Kanda poha. My mother taught me the week before I left Nashik. She says wash the poha once, never soak it. I made it on Saturday, with peanuts, a little sugar, and lemon at the end. My roommates ask for it.",
      more: "At home Saturday breakfast was always poha, with my father reading the paper. When I make it here the smell is the same. I put sev on top, the way the stall near our college did.",
    },
    nikhil: {
      quality: "specific",
      text: "Tomato pappu, the dal from home. My grandmother's measure is two tomatoes to a fistful of dal, which I have converted to 180 grams and 60. I made it on Wednesday. It takes 22 minutes, including the cooker cooling.",
      more: "She was not impressed by the grams. She said the hand knows. But mine tastes the same every time and hers depends on her mood, which my grandfather confirms quietly.",
    },
    pranjal: {
      quality: "specific",
      text: "Masor tenga, the sour fish curry from home, with tomato and a little lemon. My mother taught me the week before I left Jorhat. I made it three Sundays ago with rohu, because the right river fish does not reach here.",
      more: "She says it should taste light enough to eat on a hot afternoon. Mine is nearly there. My flatmates had never had it before, and now they ask when the sour fish is coming back.",
    },
    manoj: {
      quality: "specific",
      text: "Girmit, the evening snack of Hubballi. Puffed rice, onion, tomato, a tamarind masala, and fried gram powder on top. My father taught me. He used to eat it at the bus stand after duty. I made it on Friday when it rained.",
      more: "You cannot get proper girmit here. They make it like bhel and it is not the same. My father says the bus stand one is still Rs 20. When I go home I eat it there before I go to the house.",
    },
    harsha: {
      quality: "generic",
      pasted: true,
      text: "I am passionate about food and love trying new recipes. I can cook a variety of dishes and I believe cooking together is a great way to bond. Nothing brings more joy than sharing a home-cooked meal with loved ones.",
      more: "Food is a language of love. I am always excited to explore new flavours and cuisines.",
    },
    shubham: {
      quality: "funny",
      text: "Maggi, and I will defend it. Onion and green chilli first, masala into the oil and not the water, one egg at the end, left alone. Nobody taught me, I failed my way here in hostel. Last made: last night, 12.40 am.",
      more: "Tanmay cooks actual food and looks down on this, and still eats half of it every single time. I am learning dal from him now. Current status: it has water in it, which is progress.",
    },
    ashutosh: {
      quality: "specific",
      text: "Dalma. Jejema taught me on the phone, and her measures are 'some' and 'till it looks right'. Dal, raw banana, pumpkin, and panch phutana in ghee at the end. I made it last Sunday. Properly means two times in three.",
      more: "When it works, the flat smells like our kitchen in Cuttack at noon. When it fails I do not tell her. She can tell anyway, from the way I say hello.",
    },
  },

  // ------------------------------------------------------------------------
  // What is something you changed your mind about in the last two years? What changed it?
  "changed-mind": {
    karthik: {
      quality: "generic",
      text: "I used to think that work was the most important thing. Now I have realised that work-life balance matters more. Over time I understood that health, family and peace of mind are what really count in the long run.",
      more: "It was a gradual change. I think everyone goes through this realisation at some point.",
    },
    sourav: {
      quality: "too_long",
      text: "I used to think counselling was only for people with serious problems, and (I am a bit ashamed of this) I said so to a friend. Then my manager Revathi, the most sorted person I know, mentioned in a one-to-one that she had been going for three years, as casually as the gym. That one sentence did more than any article. I went for six sessions last year, for the overthinking.",
      more: "I apologised to that friend, at length, as you can imagine. The counsellor said I explain things to control how they land. I had explained my whole week to her before she said it, so the evidence was strong.",
    },
    faizan: {
      quality: "thoughtful",
      text: "I thought living far from home meant I was failing my parents. Then Abbu fell ill in January, and I could pay for a private room myself. He told the nurse, 'my son arranged it'. Being far was how I became useful.",
      more: "I used to feel guilty every time I ate well here. After that week it changed. I still go home every three months, but I have stopped apologising for the months in between.",
    },
    joel: {
      quality: "thoughtful",
      text: "I believed that if I stayed quiet, people would understand what I meant. In my last review my lead, Priya, said, 'I cannot promote what I cannot hear.' She was kind about it. Now I speak once in every meeting. I count.",
      more: "Once a meeting sounds small. In the first month my ears went hot each time. Now it is mostly fine. I was promoted in April, and she said it was not for the code. The code was always there.",
    },
    gurpreet: {
      quality: "funny",
      text: "South Indian breakfast. I arrived saying nothing beats a paratha and idli is steamed air. Two years and one Mrs Shetty later, I eat set dosa four times a week, and I got defensive when my cousin called it light food.",
      more: "Mrs Shetty next door sent over neer dosa with chicken curry one morning and my whole belief system fell. I have not told my mother how often I skip paratha. Some things a family is not ready for.",
    },
    aditya: {
      quality: "generic",
      pasted: true,
      text: "Over the last two years, I have changed my perspective on many things. I have learnt that change is the only constant and that we should always be open to new ideas. Every experience teaches us something valuable.",
      more: "I believe in continuous learning and self-improvement. Life is the best teacher.",
    },
    nikhil: {
      quality: "thoughtful",
      text: "I thought an hour had to be planned to count. Then my grandfather fell ill, and I spent nine unplanned days in Warangal sitting with him on the verandah. Best nine days of the year. I now leave Sunday afternoon blank.",
      more: "He mostly talked about a canal he helped survey in 1974. I did not open the laptop once. The blank slot is written into my sheet as 'nothing'. I know how that sounds, but it works.",
    },
    pranjal: {
      quality: "thoughtful",
      text: "I was sure I would go back to Assam by 30. I turned 30 here. What changed it was small: my flatmate's mother, visiting, called me 'our Pranjal' to a neighbour. I had become from here as well, without deciding to.",
      more: "I still check flight prices to Jorhat most weeks, out of habit. But this time I renewed the lease for two years, and I bought a proper bed in place of the mattress on the floor. That says it better than I can.",
    },
    manoj: {
      quality: "specific",
      text: "I used to think cooking was not my work. Then my cousin had dengue last year, and for eleven days I made rice, saaru and ragi ganji from my mother's phone instructions. Now I cook four nights a week. I was only lazy.",
      more: "My mother was shocked the first time I asked her how much water for rice. She thought someone had forced me. Now she sends me small recipes as voice messages, and I have 30 of them saved.",
    },
    harsha: {
      quality: "specific",
      text: "I thought people who leave at 6 are not serious about work. Then Lavanya, the best in my team, told me she leaves at 5.45 daily to coach kids at badminton. She ships more than me. I was confusing sitting with working.",
      more: "I started tracking what I actually finish, not the hours. It turned out that from 8 to 10 pm I was mostly scrolling at my desk. Now I leave by 7 and my manager has not even noticed, which proves her point.",
    },
    shubham: {
      quality: "specific",
      text: "I thought I was just not a fitness person. In May three floors with a 20-litre water can left me winded, and Tanmay, behind me, was not. I have walked 30 minutes a day since June 2. Missed 9 days. I am keeping count.",
      more: "I walk the same loop near the lake in Bommanahalli and listen to old Hindi film songs. I have not become a fitness person. I have become a person who walks, which turned out to be a different and easier thing.",
    },
    ashutosh: {
      quality: "specific",
      text: "I used to think Jejema told the same five stories. Last year I began writing them down, and found she changes small details for each listener. For me, the brave one is always the youngest. I listen differently now.",
      more: "For my sister, the hero is always the girl who argued back. She has been editing for her audience for seventy years and none of us noticed. I told her I had caught it. She smiled and asked if I had eaten.",
    },
  },

  // ------------------------------------------------------------------------
  // What is one thing from home that this city cannot give you?
  "miss-from-home": {
    karthik: {
      quality: "thoughtful",
      text: "The sound of my father pulling down the shop shutter at 9.15. In Madurai that was how I knew the day was over and everyone was accounted for. Here the day just trails off. I have not found a sound that replaces it.",
      more: "When I visit, I still look up from whatever I am doing when I hear it. He has oiled that shutter maybe twice in thirty years. I hope he never does it properly.",
    },
    sourav: {
      quality: "specific",
      text: "A proper adda. In Durgapur six of us sat on one culvert every evening and argued about football and nothing for two hours, with no calendar. Here, meeting one friend needs a plan, a pin and forty minutes of traffic.",
      more: "The culvert is still there, and three of the six still sit on it. Sometimes they send me a photo with a gap left where I used to sit. It is a joke, but it works on me every time.",
    },
    faizan: {
      quality: "specific",
      text: "The winter sun on our roof in Gaya. Everyone on one charpai, Ammi peeling oranges, cricket commentary on Abbu's radio, nobody in a hurry. Bengaluru has good weather all year and somehow no afternoon like that one.",
      more: "We stayed up there till the shadow of the water tank reached the charpai. That was the clock. My sister and I fought for the sunny side. I have a balcony here, but it faces a wall.",
    },
    joel: {
      quality: "specific",
      text: "Rain on a tiled roof. Here it rains on concrete and it sounds like traffic. At home in Kottayam I could tell how heavy it was with my eyes closed, and my mother would say 'stay in' without looking outside either.",
      more: "In the monsoon I sometimes play a recording of it on my phone to sleep. It is a little embarrassing. I recorded it myself from our verandah last June, forty minutes, with one cow in the middle.",
    },
    gurpreet: {
      quality: "specific",
      text: "Real winter, when you see your breath, my mother makes sarson da saag and makki di roti, and everyone shares one heater and moongphali. Bengaluru's cold is my Ludhiana October. I own a jacket for emotional reasons.",
      more: "The shells all go on one newspaper in the middle, and somebody's hand is always in somebody's way. I tried it here with my flatmates and a room heater. It was 24 degrees. We lasted ten minutes.",
    },
    aditya: {
      quality: "specific",
      text: "The Godavari ghat in Nashik in the evening, and the misal near our college, very spicy, with extra tarri. I have tried misal at three places here. It is okay, but they make it sweet. Also my mother's lemongrass chai.",
      more: "We went for misal after every exam, five of us on two bikes. I did not think it was anything special then. Now when I go home it is the first place I go, even before meeting relatives.",
    },
    nikhil: {
      quality: "generic",
      pasted: true,
      text: "The thing I miss most about home is the warmth of family and the comfort of familiar surroundings. However far we go, home will always hold a special place in our hearts. Bengaluru has given me a lot, but home is home.",
      more: "I try to visit whenever I can. Family and roots are what keep us grounded in life.",
    },
    pranjal: {
      quality: "thoughtful",
      text: "Early dark. In Jorhat in December the sun is gone by 4.30 and the whole town turns inward: lamps, tea, people actually at home. Here the evening is long and bright, and I feel I should be using it. I miss being let off.",
      more: "My colleagues find it sad when I describe it. It is not sad. It is as if the day gives you permission to stop. In winter I have started drawing the curtains at 5, which my flatmates find strange.",
    },
    manoj: {
      quality: "generic",
      text: "I miss my family and home food the most. Home is home, whatever you say. Bengaluru is a good city with good opportunities, but the feeling of your own place and your own people cannot come anywhere else.",
      more: "That is why I go home often. Being with family gives a different kind of peace.",
    },
    harsha: {
      quality: "specific",
      text: "Real spice. I am from Guntur, where the chillies come from. Here they serve me 'Andhra style' and I can still feel my tongue. My mother's gongura pickle is the only thing that works, and my roommates fear the jar.",
      more: "She sends one jar every two months and writes the date on the lid. I finished the last one in five weeks and had to manage with shop pickle, which is like tomato sauce. The new jar came on Tuesday, thankfully.",
    },
    shubham: {
      quality: "funny",
      text: "Being insulted with affection. In Kanpur the samosa man, my barber and my own uncle all greet me by saying I have put on weight. Here everyone is polite and calls me sir. I did not know respect could feel this lonely.",
      more: "On my last visit the barber asked whether Bengaluru does not sell combs. I felt completely at home. Tanmay has been trying to fill the gap here and is doing well, but he lacks the Kanpur vocabulary.",
    },
    ashutosh: {
      quality: "too_long",
      text: "Dahibara aloo dum from the cycle vendors of Cuttack. It sounds like only a snack, so let me explain. At 7 in the morning the vendor reaches Bidanasi with a big aluminium pot on his cycle. Bara soaked in thin curd water, hot aloo dum poured over, then ghuguni, then sev and onion. Rs 30 a plate when I left. People stand around the cycle and eat together, lawyers, students, everyone.",
      more: "A place in Koramangala claims to serve it. They use thick curd and give it in a bowl with a spoon, which is two crimes. When I go home I stop for a plate before I reach the house, and my mother knows it.",
    },
  },

  // ------------------------------------------------------------------------
  // When did you last apologise to someone? What was it for?
  "last-apology": {
    karthik: {
      quality: "funny",
      text: "Last Tuesday, to our cook Shanthamma. I had confidently explained how to improve her rasam. She listened, changed nothing, and it was perfect. I said sorry. She said, 'it is okay, you are educated'. Still recovering.",
      more: "She has cooked for forty years and I have one lemon rice. I do not know what came over me. I bought her the coffee powder she likes as a peace offering, and she accepted it like a queen accepting tax.",
    },
    sourav: {
      quality: "thoughtful",
      text: "Two weeks ago, to a junior, Megha. I corrected her on a team call, then explained why for five minutes. The correction was right. The five minutes were not. I told her so next morning in two sentences, a record for me.",
      more: "She said it was fine, but I had noticed her go quiet in meetings after that call. Since the apology she has disagreed with me twice in public. I take that to mean it worked.",
    },
    faizan: {
      quality: "generic",
      pasted: true,
      text: "I believe that apologising is a sign of strength, not weakness. Whenever I realise I have made a mistake, I do not hesitate to say sorry. A sincere apology can heal relationships and help us grow as individuals.",
      more: "Nobody is perfect. What matters is that we accept our mistakes and learn from them.",
    },
    joel: {
      quality: "specific",
      text: "On Sunday, to my mother. She called three times last week and I let it ring, tired of people. On the fourth I picked up and she only said, 'you are alive, good'. I said sorry. She said, eat properly. That was all.",
      more: "I know she waits for her break in the ward to call, so three missed calls are three breaks. I have set a reminder now for Wednesday and Sunday. I would rather she did not have to count.",
    },
    gurpreet: {
      quality: "specific",
      text: "Yesterday. I told the office lunch table that Harman had cried at a cartoon film, which he had told me more or less in confidence. He laughed there and was quiet in the auto. I said sorry at home and made aloo paratha.",
      more: "It was the one with the old man and the balloons, and honestly I cried too, which I should have said at the table. I told the lunch group the next day. Now we are both known for it, which is fair.",
    },
    aditya: {
      quality: "generic",
      text: "I apologise whenever I feel I have hurt someone, even if it was not intentional. Recently I said sorry to a friend for a small misunderstanding. Saying sorry does not make anyone small, it keeps relationships strong.",
      more: "I do not like to keep any negativity in my mind. It is better to clear things and move on.",
    },
    nikhil: {
      quality: "specific",
      text: "On the 3rd, to Sumanth. As a surprise I had moved his shelf of spices into labelled jars while he was away. He could find nothing, and his mother's masala got mixed with a shop one. I meant well. That did not matter.",
      more: "The labels were alphabetical, which I still think is right in principle. But it was his shelf. I helped him put it back his way, and his mother sent a fresh packet. The jars are in my cupboard now, with my own things in them.",
    },
    pranjal: {
      quality: "thoughtful",
      text: "Last month, to my brother. When our father fell, I told him, 'you live near, you should have seen the loose step'. It was fear, and it landed on him. I called back two days later. He had already fixed the step.",
      more: "He did not make me say much. He sent a photo of the new step with the cement still wet. Between brothers, I think that was him accepting it. I am trying to be afraid without handing it to someone.",
    },
    manoj: {
      quality: "specific",
      text: "Last Saturday, to my mother. I had promised to come for my cousin's engagement, then took weekend overtime and told her only on Friday night. She had made holige for me. I said sorry on the phone and went next weekend.",
      more: "She had kept four holige in the fridge for the whole week. They were not the same, but I ate all four in front of her. With my mother, sorry on the phone is only half. The rest is turning up.",
    },
    harsha: {
      quality: "too_long",
      text: "Okay this is recent, like four days ago. In our team chat I joked about a bug and said 'whoever wrote this was sleeping', thinking it was my own old code. It was not mine, it was Lavanya's, and she saw it, and so did the manager. I felt terrible for two hours then went to her desk and said sorry directly, not on chat, and told the group I had not checked the history before talking.",
      more: "The funny part is that the bug before that one really was mine. I fixed both. Now before I say anything about any code I check who wrote it, and three times out of four it is me only.",
    },
    shubham: {
      quality: "specific",
      text: "Monday, to Tanmay. He had an interview at 9 and I owed him an ironed shirt, having burnt his last one. I forgot, and at 8.40 I joked about it. He did not laugh. I said sorry without a joke and ironed it in four minutes.",
      more: "He got the job, so the shirt was not cursed. But he said the joke at 8.40 was worse than the forgetting. I am learning that the order should be sorry first and funny after, if at all.",
    },
    ashutosh: {
      quality: "specific",
      text: "Last week, to Jejema. She was telling the 1982 flood story again and I said, 'yes, I know this one'. She stopped. Ten minutes later I called back and asked for it from the start. She added a boat I had never heard of.",
      more: "The boat belonged to a neighbour and carried eleven people and one goat, she says. Either she kept this detail back for forty years or she invented it to punish me. Both are possible. I wrote it down.",
    },
  },
};

/**
 * One all-purpose answer per man, used when the asker wrote a question in her
 * own words and it could not be matched to a card. A persona cannot honestly
 * answer a question it has never seen, so these say as much in his own voice.
 * The page tells the reader that this is what she is looking at.
 */
export const STOCK_ANSWERS: Record<string, { text: string; more: string }> = {
  karthik: {
    text: "I have typed and deleted three clever answers to this. The honest one is that I do not fully know, and I would rather admit it than perform. Ask me again over filter coffee. I will have a worse joke and a better answer.",
    more: "I meant that. Some things I can only answer badly in writing. In person I will at least be badly honest.",
  },
  sourav: {
    text: "I could write a full page on this (which is my usual problem), so for once I will keep it short. The true answer depends on the day you ask me. What I can promise is the long version, given honestly, when you want it.",
    more: "There is a lot more to say, and I would say all of it. I only did not want to fill your screen before you had asked.",
  },
  faizan: {
    text: "Honestly, I had not thought about this before today. I do not want to write something nice just to sound good. Give me the chance to answer it properly in a conversation, and I will tell you the truth as I know it.",
    more: "I am still thinking about it. I would rather give you a slow true answer than a fast neat one.",
  },
  joel: {
    text: "I am not sure I have a good answer for this. I thought about it for some time. I think I would need to know you a little to answer it properly. I am better in a conversation than in a first reply, if that helps.",
    more: "Sorry, that was not much. It takes me a while. I do want to answer it.",
  },
  gurpreet: {
    text: "Good question, and I am smiling because nobody has asked me this. The honest answer needs more room than this box, and a cup of chai. Short version: I am a straightforward person and what you see is what you get.",
    more: "The long version comes with chai and a lot of hand movements. It does not work as well in typing.",
  },
  aditya: {
    text: "That is a very interesting question. I think it depends on the situation and on the person. I am a simple person and I believe in honesty and understanding. I would like to know your thoughts on this as well.",
    more: "I think everyone has a different view on such things. The important thing is to respect each other's opinion.",
  },
  nikhil: {
    text: "I would like to give you a precise answer and I do not have one yet. I usually need a day and a list before I know what I think. What I can say now is that I take a question like this seriously and I will not bluff.",
    more: "I have started the list. It has two points so far and I am not sure about the second one.",
  },
  pranjal: {
    text: "I have been turning this over for a while and I do not want to tidy it into a neat line. Some answers I only find while saying them to someone. I would be glad to try, slowly, if you are willing to hear a rough one.",
    more: "It is still rough. I think it will stay that way until I have said it aloud to a person and seen her face.",
  },
  manoj: {
    text: "I am not a person who writes big answers. For this question I do not have a ready reply, I will be honest about that. I feel it is better to talk directly than to write something here only for the sake of writing.",
    more: "I do not have more to add in writing. If we talk, I will answer whatever you ask, straight.",
  },
  harsha: {
    text: "Honestly I did not expect this question, and my first three answers were all bad, so I deleted them. I think I will know what I actually think only when I am saying it to you. I am a talker more than a writer, sorry.",
    more: "I tried again just now and it came out even longer and worse. In person I am much better, I promise.",
  },
  shubham: {
    text: "My first instinct was to make a joke here and I am resisting it. The truth is that I do not have a polished answer. I have an unpolished one, which is that I am still working this out, and I am okay with saying so.",
    more: "Still resisting the joke. The serious version is that I have not decided yet, and I would rather tell you that than invent something.",
  },
  ashutosh: {
    text: "I do not have a quick answer to this, and my grandmother says quick answers are usually borrowed ones. I would like to think about it properly. If we speak, I will tell you what I really feel and not what sounds good.",
    more: "I asked my grandmother what she would say. She asked if you had eaten. So I am still on my own with this one.",
  },
};

/**
 * Words that point to each card. When an asker writes her own question, the
 * engine counts how many of these appear in it and answers as if she had
 * asked the card with the most, so that the seeded answers are at least about
 * the right subject. No word appears under two cards.
 */
export const CARD_KEYWORDS: Record<string, string[]> = {
  "last-sunday": ["sunday", "saturday", "weekend", "weekends", "routine", "morning", "evening", "holiday", "sleep"],
  "money-home": ["money", "spend", "spending", "save", "saving", "savings", "budget", "rupees", "afford", "loan"],
  "first-month-here": ["kindest", "kind", "kindness", "bengaluru", "bangalore", "arrived", "newcomer", "stranger", "helped"],
  "other-city": ["offer", "job", "career", "relocate", "transfer", "abroad", "distance", "promotion", "ambition"],
  "who-you-call": ["wrong", "call", "crisis", "emergency", "trouble", "problem", "worst", "phone", "support"],
  "parents-disagree": ["parents", "mother", "father", "mom", "dad", "family", "disagree", "argument", "conflict"],
  "unasked-chore": ["chore", "chores", "housework", "cleaning", "dishes", "laundry", "household", "tidy", "unasked"],
  "hard-to-live-with": ["flatmate", "roommate", "annoying", "habit", "habits", "flaw", "flaws", "weakness", "hardest"],
  "one-dish": ["cook", "cooking", "dish", "recipe", "food", "kitchen", "meal", "eat", "maggi"],
  "changed-mind": ["changed", "mind", "opinion", "belief", "view", "rethink", "realise", "learnt", "differently"],
  "miss-from-home": ["miss", "missing", "home", "hometown", "homesick", "native", "nostalgia", "childhood"],
  "last-apology": ["apologise", "apologize", "apology", "sorry", "forgive", "mistake", "regret", "hurt", "fight"],
};
