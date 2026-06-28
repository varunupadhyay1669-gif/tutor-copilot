// The gotcha library: the canonical trap questions kids use to test
// (and try to break) a tutor. They are utterly predictable, so every one
// of them gets an instant scripted response — no LLM round trip. The
// moment a student tries to stump the coach becomes the best two minutes
// of the lesson.

export type Gotcha = {
  id: string;
  label: string;
  // Lowercase phrases; any single hit matches. Order entries from most
  // specific to least so "zero by zero" wins over "divide by zero".
  patterns: string[];
  studentAsks: string;
  script: { english: string; hinglish: string };
  boardText: string | null;
  tutorNote: string;
};

export const GOTCHAS: Gotcha[] = [
  {
    id: "zero-by-zero",
    label: "What is 0 ÷ 0?",
    patterns: ["0/0", "0 by 0", "zero by zero", "zero divided by zero"],
    studentAsks: "But what is zero divided by zero? Is it 1?",
    script: {
      english:
        "Oh, this one is sneaky — let's test it together. Division asks a question: 0 divided by 0 asks 'what number times 0 gives 0?' Try any number — 5 times 0 is 0, 100 times 0 is 0, they ALL work. When every answer works, maths refuses to pick one, so we call it 'indeterminate'. You just asked a question mathematicians argued about for centuries!",
      hinglish:
        "Arre, yeh toh tricky hai — chalo saath mein test karte hain. Division ek sawaal poochta hai: 0 divided by 0 ka matlab 'kaunsa number 0 se multiply karke 0 dega?' Koi bhi try karo — 5 × 0 = 0, 100 × 0 = 0, SAB chalte hain. Jab har answer sahi ho, maths koi ek nahi chunta — isse 'indeterminate' kehte hain. Tumne wahi sawaal poocha jo bade mathematicians ne centuries tak discuss kiya!",
    },
    boardText: "0 ÷ 0 = ? → ? × 0 = 0 → 5 works, 100 works, ALL work → no single answer",
    tutorNote:
      "Key idea: division is reverse multiplication. 0/0 has every answer, x/0 (x≠0) has no answer. Both are undefined, but for opposite reasons.",
  },
  {
    id: "divide-by-zero",
    label: "Why can't we divide by zero?",
    patterns: [
      "divide by zero",
      "divide by 0",
      "divided by zero",
      "divided by 0",
      "zero se divide",
      "0 se divide",
      "1/0",
    ],
    studentAsks: "Why can't we divide by zero?",
    script: {
      english:
        "Great question — let's actually try it. If I have 6 chocolates and share them among 2 friends, each gets 3. Among 1 friend, 6. Now share 6 chocolates among ZERO friends — how much does each friend get? There are no friends! The question itself stops making sense. That's why maths says 'undefined' — not because it's against the rules, but because the question breaks.",
      hinglish:
        "Bahut accha sawaal — chalo karke dekhte hain. 6 chocolates ko 2 doston mein baanto, har ek ko 3 milti hain. 1 dost ho toh 6. Ab 6 chocolates ko ZERO doston mein baanto — har dost ko kitni mili? Dost hain hi nahi! Sawaal ka matlab hi khatam ho gaya. Isliye maths kehta hai 'undefined' — rule todne ki baat nahi, sawaal hi toot jaata hai.",
    },
    boardText: "6 ÷ 2 = 3   ·   6 ÷ 1 = 6   ·   6 ÷ 0 = ? (share among nobody?)",
    tutorNote:
      "If they push further: 6÷0.1=60, 6÷0.01=600 — the answers explode as the divisor shrinks, so there's no number big enough.",
  },
  {
    id: "point-nine-repeating",
    label: "Is 0.999... equal to 1?",
    patterns: ["0.999", ".999", "0.9 repeating", "point nine repeating", "0.99999"],
    studentAsks: "Is 0.9999... really equal to 1? That feels wrong.",
    script: {
      english:
        "I love that you brought this up — watch this magic trick. You agree 1/3 is 0.333 repeating, right? Now multiply both sides by 3. Left side: 3 × 1/3 = 1. Right side: 0.999 repeating. Same thing, two costumes. It FEELS wrong because the nines never stop — but that's exactly why nothing fits in the gap between 0.999... and 1.",
      hinglish:
        "Kya sawaal poocha hai — ek magic trick dekho. 1/3 = 0.333 repeating, theek hai na? Ab dono sides ko 3 se multiply karo. Left side: 3 × 1/3 = 1. Right side: 0.999 repeating. Dono same cheez hain, bas alag costume mein. Ajeeb isliye lagta hai kyunki nines kabhi rukte nahi — lekin isi wajah se 0.999... aur 1 ke beech mein koi gap hi nahi bachta.",
    },
    boardText: "1/3 = 0.333...  → ×3 both sides →  1 = 0.999...",
    tutorNote:
      "If they resist, ask: 'what number would fit between 0.999... and 1?' There isn't one — that's what 'equal' means for decimals.",
  },
  {
    id: "biggest-number",
    label: "What is the biggest number?",
    patterns: [
      "biggest number",
      "largest number",
      "last number",
      "sabse bada number",
      "sabse badi number",
    ],
    studentAsks: "What's the biggest number in the world?",
    script: {
      english:
        "Let's play a game — you tell me the biggest number you can think of, and I'll beat it in one second. ... See, whatever you say, I just add 1! That's the actual answer: numbers never end, there is no last one. The really cool part? You've just proved something — that's what mathematicians call infinity, and it's not a number, it's the fact that counting never stops.",
      hinglish:
        "Ek game khelte hain — tum apna sabse bada number bolo, main usse ek second mein haraunga. ... Dekha? Tum jo bhi bolo, main bas 1 add kar dunga! Yahi asli answer hai: numbers kabhi khatam nahi hote, koi last number nahi hai. Aur mast baat? Tumne abhi ek cheez PROVE kar di — isi ko mathematicians infinity kehte hain. Yeh number nahi hai, yeh fact hai ki counting kabhi rukti nahi.",
    },
    boardText: "your number N → N + 1 is bigger → no last number!",
    tutorNote:
      "Actually play the game — let the student say a number first. The +1 reveal lands much harder after they've tried.",
  },
  {
    id: "infinity",
    label: "What is infinity + 1?",
    patterns: [
      "infinity plus",
      "infinity + 1",
      "infinity se bada",
      "bigger than infinity",
      "infinity minus",
      "what is infinity",
      "infinity kya",
    ],
    studentAsks: "What's infinity plus one? Is it bigger than infinity?",
    script: {
      english:
        "Here's the secret almost nobody tells you: infinity is not a number, so it doesn't do number things. It's a direction — like asking 'what's north of the North Pole?' Adding 1 to infinity is like adding 1 to 'forever'. Forever plus a day is... still forever! In higher classes you'll meet different SIZES of infinity — yes, that's real, and it's one of the most mind-bending ideas in all of maths.",
      hinglish:
        "Ek secret jo koi nahi batata: infinity number hai hi nahi, toh woh number waale kaam nahi karta. Yeh ek direction hai — jaise poochna 'North Pole ke north mein kya hai?' Infinity mein 1 add karna matlab 'hamesha' mein ek din add karna. Hamesha plus ek din... phir bhi hamesha! Aage ki classes mein tumhe alag-alag SIZE ki infinities milengi — haan, yeh sach hai, aur yeh maths ka sabse dimaag-ghoomane-wala idea hai.",
    },
    boardText: "infinity = 'never stops' (a direction, not a number)",
    tutorNote:
      "Don't get pulled into infinity arithmetic — the 'not a number' framing is the honest grade-school answer and it satisfies.",
  },
  {
    id: "minus-times-minus",
    label: "Why is minus × minus = plus?",
    patterns: [
      "minus into minus",
      "minus times minus",
      "negative times negative",
      "minus minus plus",
      "negative into negative",
    ],
    studentAsks: "Why does minus times minus give plus?",
    script: {
      english:
        "Think of it as a video. Walking forward is plus, walking backward is minus. Now: playing a video of you walking backward... in REVERSE — which way do you seem to move? Forward! Reversing a reversal brings you back. Minus times minus is exactly that: flip, then flip again — you face forward.",
      hinglish:
        "Ek video socho. Aage chalna plus hai, peeche chalna minus. Ab: tum peeche chal rahe ho, aur woh video REVERSE mein chalaayi jaaye — tum kis taraf jaate dikhte ho? Aage! Ulta ka ulta seedha. Minus into minus bilkul yahi hai: flip, phir se flip — aur tum aage dekh rahe ho.",
    },
    boardText: "backward (−) played in reverse (−) = looks forward (+)",
    tutorNote:
      "If they want more: show the pattern 3×(−2)=−6, 2×(−2)=−4, 1×(−2)=−2, 0×(−2)=0... each step adds 2, so (−1)×(−2) must be +2.",
  },
  {
    id: "root-of-negative",
    label: "Square root of a negative?",
    patterns: [
      "root of minus",
      "root of negative",
      "square root of minus",
      "square root of negative",
      "root minus 1",
      "root -1",
    ],
    studentAsks: "What's the square root of minus 1?",
    script: {
      english:
        "Ooh, you've knocked on a famous door. Try it: what times itself gives −1? Positive × positive is positive. Negative × negative is ALSO positive. So no normal number works — for now, the honest answer is 'no real number can do it'. But here's the spoiler: mathematicians invented a brand-new kind of number for exactly this, called i — imaginary numbers. They run your phone's signal processing. You'll officially meet them in class 11.",
      hinglish:
        "Wah, tumne ek famous darwaza khatkhata diya. Khud try karo: kya cheez khud se multiply hoke −1 degi? Positive × positive = positive. Negative × negative BHI positive. Toh koi normal number kaam nahi karta — abhi ke liye sach yahi hai: 'koi real number nahi kar sakta'. Lekin spoiler sun lo: mathematicians ne iske liye ek naya number hi invent kar diya — i, imaginary numbers. Tumhare phone ka signal inhi pe chalta hai. Class 11 mein officially milenge.",
    },
    boardText: "(+)×(+) = +   ·   (−)×(−) = +   → nothing squares to −1 ... yet (class 11: i)",
    tutorNote:
      "The 'spoiler' framing turns an 'I can't answer that' into a cliffhanger. Don't attempt complex numbers beyond this.",
  },
  {
    id: "zero-even-odd",
    label: "Is zero even or odd?",
    patterns: ["zero even", "0 even", "zero odd", "is 0 even", "0 even ya odd"],
    studentAsks: "Is zero an even number or odd?",
    script: {
      english:
        "Let's catch it with a pattern. Even, odd, even, odd: 4 even, 3 odd, 2 even, 1 odd, 0...? The pattern says even! And check the rule: even numbers can be split into two equal teams. Zero splits into two teams of zero — perfectly equal. So yes, zero is even. You'd be surprised how many adults get this wrong.",
      hinglish:
        "Pattern se pakadte hain. Even, odd, even, odd: 4 even, 3 odd, 2 even, 1 odd, 0...? Pattern bolta hai even! Aur rule check karo: even number do barabar teams mein bat'ta hai. Zero bhi do teams mein bat'ta hai — zero aur zero, bilkul barabar. Toh haan, zero even hai. Kitne bade-bade log isme galti karte hain, tum nahi kiye!",
    },
    boardText: "4 even · 3 odd · 2 even · 1 odd · 0 → even (0 = 2 × 0)",
    tutorNote: "Formal rule: a number is even if it equals 2 × some whole number. 0 = 2 × 0. Done.",
  },
  {
    id: "one-prime",
    label: "Is 1 a prime number?",
    patterns: ["1 prime", "one a prime", "1 a prime", "one prime number", "1 prime hai"],
    studentAsks: "Is 1 a prime number? It's only divisible by itself!",
    script: {
      english:
        "Sharp thinking — and here's the fine print. A prime needs exactly TWO different factors: 1 and itself. Take 7: factors are 1 and 7 — two different ones, prime. Now take 1: its only factor is... 1. Just one factor, not two. So 1 misses the club's entry rule. Mathematicians actually changed this definition about a hundred years ago to make other rules work cleanly.",
      hinglish:
        "Tez dimaag — lekin fine print suno. Prime ko chahiye exactly DO alag factors: 1 aur khud. 7 lo: factors 1 aur 7 — do alag, prime. Ab 1 lo: uska factor sirf... 1. Bas ek factor, do nahi. Toh 1 club ke entry rule mein fit nahi hota. Mazey ki baat — mathematicians ne yeh definition kareeb sau saal pehle change ki thi, taaki baaki rules clean rahein.",
    },
    boardText: "prime = exactly 2 different factors · 7 → {1, 7} ✓ · 1 → {1} ✗",
    tutorNote:
      "If asked why the rule exists: with 1 as prime, 6 = 2×3 = 1×2×3 = 1×1×2×3... unique factorisation breaks.",
  },
  {
    id: "zero-factorial",
    label: "Why is 0! = 1?",
    patterns: ["0!", "zero factorial", "0 factorial"],
    studentAsks: "Why is zero factorial equal to 1 and not 0?",
    script: {
      english:
        "Factorial counts arrangements. 3 books on a shelf: 6 ways. 2 books: 2 ways. 1 book: 1 way. Now — zero books on the shelf. How many ways can the shelf look? Exactly one way: empty! Not zero ways — the empty shelf IS an arrangement. That's why 0! = 1.",
      hinglish:
        "Factorial ginta hai arrangements. Shelf pe 3 books: 6 tareeke. 2 books: 2 tareeke. 1 book: 1 tareeka. Ab — shelf pe zero books. Shelf kitne tareeke se dikh sakti hai? Exactly ek tareeka: khaali! Zero tareeke nahi — khaali shelf bhi ek arrangement hai. Isliye 0! = 1.",
    },
    boardText: "3! = 6 ways · 2! = 2 · 1! = 1 · 0! = 1 (the empty shelf is one way)",
    tutorNote:
      "Pattern version if needed: 3! = 4!/4, 2! = 3!/3, 1! = 2!/2, so 0! = 1!/1 = 1.",
  },
  {
    id: "why-bodmas",
    label: "Who decided BODMAS?",
    patterns: ["why bodmas", "bodmas kyu", "bodmas kyun", "who made bodmas", "why pemdas", "bodmas why"],
    studentAsks: "Why BODMAS? Who decided multiplication comes first?",
    script: {
      english:
        "Honest answer? It's a traffic rule, not a law of nature. Look: 2 + 3 × 4. If we read left to right we get 20; multiplication-first gives 14. Both are 'logical' — but maths needs everyone everywhere to get the SAME answer from the same line. So the world agreed on one convention, like driving on one side of the road. The deep part isn't the order — it's that maths needs zero ambiguity.",
      hinglish:
        "Sach bolun? Yeh traffic rule hai, nature ka law nahi. Dekho: 2 + 3 × 4. Left se right padho toh 20; multiplication pehle karo toh 14. Dono 'logical' hain — lekin maths mein duniya ke har kone mein ek hi line ka SAME answer aana chahiye. Toh sabne ek convention pakka kar liya, jaise road ke ek side drive karna. Gehri baat order nahi hai — gehri baat yeh hai ki maths mein ambiguity zero honi chahiye.",
    },
    boardText: "2 + 3 × 4 → left-to-right: 20 ✗ vs convention: 14 ✓ (one world, one answer)",
    tutorNote:
      "This defuses 'maths is arbitrary' feelings: conventions exist so the subject stays universal.",
  },
  {
    id: "pi-endless",
    label: "Why does pi never end?",
    patterns: [
      "pi never end",
      "value of pi",
      "pi ka value",
      "22/7",
      "why is pi",
      "pi kya hai",
      "pi kab khatam",
    ],
    studentAsks: "Why does pi go on forever? Isn't it just 22/7?",
    script: {
      english:
        "Careful — 22/7 is an impostor! It's a handy approximation, but real pi starts 3.14159..., and 22/7 is 3.14285... — they part ways at the third decimal. Pi is the answer to 'how many times does a circle's width fit around its edge?' — and that answer happens to be a number that no fraction can capture exactly. Numbers like that are called irrational, and pi is the most famous one in the universe.",
      hinglish:
        "Dhyaan se — 22/7 ek impostor hai! Woh sirf approximation hai. Asli pi shuru hota hai 3.14159..., aur 22/7 hai 3.14285... — teesre decimal pe hi raaste alag. Pi answer hai is sawaal ka: 'circle ki chaudai uske kinare ke around kitni baar fit hoti hai?' — aur woh answer aisa number nikla jo koi bhi fraction exactly pakad nahi sakta. Aise numbers ko irrational kehte hain, aur pi universe ka sabse famous irrational number hai.",
    },
    boardText: "pi = 3.14159265...  ·  22/7 = 3.14285714...  → different from 3rd decimal!",
    tutorNote:
      "The 22/7 vs pi mismatch is checkable on any calculator — let the student verify it live, it lands beautifully.",
  },
  {
    id: "ramanujan-sum",
    label: "Is 1+2+3+... = −1/12?",
    patterns: ["-1/12", "minus 1 by 12", "minus one by twelve", "sum of all numbers", "ramanujan"],
    studentAsks: "I saw a video saying 1+2+3+... forever equals minus 1/12?!",
    script: {
      english:
        "You found one of the internet's favourite maths mysteries! Here's the truth: with normal addition, 1+2+3+... just grows forever — it never equals anything, certainly not a negative fraction. That −1/12 comes from a special advanced technique that assigns a 'label' to endless sums — useful in physics, but it is NOT normal adding. Fun fact for you: the genius behind it was Srinivasa Ramanujan — an Indian mathematician who taught himself from a borrowed book.",
      hinglish:
        "Tumne internet ka favourite maths mystery dhoondh liya! Sach yeh hai: normal addition se 1+2+3+... bas badhta jaata hai — kabhi kisi cheez ke equal nahi hota, negative fraction toh bilkul nahi. Woh −1/12 ek special advanced technique se aata hai jo endless sums ko ek 'label' deti hai — physics mein kaam aati hai, lekin woh normal jodna NahI hai. Aur garv ki baat: uske peeche the Srinivasa Ramanujan — Indian mathematician jinhone udhaar ki kitaab se khud maths seekhi.",
    },
    boardText: "1+2+3+... grows forever (diverges) · −1/12 = advanced 'label', not normal addition",
    tutorNote:
      "The Ramanujan hook turns a confusing video into a pride moment. Don't attempt to justify the −1/12 derivation.",
  },
  {
    id: "calculator-wrong",
    label: "Why does 0.1 + 0.2 look wrong on screens?",
    patterns: ["0.1 + 0.2", "0.1+0.2", "0.30000000", "calculator wrong", "calculator galat", "computer wrong answer"],
    studentAsks: "My computer says 0.1 + 0.2 = 0.30000000004. Is the computer bad at maths?",
    script: {
      english:
        "Ha! You caught the computer's secret. Computers count in binary — only 0s and 1s. And in binary, 0.1 is like 1/3 in decimal: it goes 0.0001100110011... forever! The computer has to chop it off somewhere, and that tiny chopped crumb shows up as 0.0000000004. The computer isn't bad at maths — it's just speaking a language where 0.1 never ends.",
      hinglish:
        "Haha! Tumne computer ka secret pakad liya. Computer binary mein ginta hai — sirf 0 aur 1. Aur binary mein 0.1 waisa hi hai jaise decimal mein 1/3: woh 0.0001100110011... forever chalta hai! Computer ko kahin na kahin kaat'na padta hai, aur wahi kata hua chhota tukda 0.0000000004 ban ke dikh jaata hai. Computer maths mein kamzor nahi hai — woh bas aisi bhasha bolta hai jisme 0.1 kabhi khatam nahi hota.",
    },
    boardText: "decimal: 1/3 = 0.333... never ends · binary: 0.1 = 0.000110011... never ends → tiny crumb",
    tutorNote:
      "Analogy anchor: 'just like 1/3 has no exact decimal, 0.1 has no exact binary'. One sentence, done.",
  },
];

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

export function matchGotcha(input: string): Gotcha | null {
  const text = normalize(input);
  if (text.length < 2) return null;
  for (const gotcha of GOTCHAS) {
    if (gotcha.patterns.some((p) => text.includes(p))) return gotcha;
  }
  return null;
}
