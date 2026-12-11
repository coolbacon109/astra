// Lazy-loaded Astra AI View (/ai) - Reference-Grade Layout (Model Logos, Mode Selector, Copy/Regenerate/Export, Screen Share)
const AI_MODEL_STORAGE = 'astra.ai.model';
const AI_MODE_STORAGE = 'astra.ai.mode';
const AI_PERSONA_STORAGE = 'astra.ai.persona';

const VERITY_ICON_IMG = `<img src="/assets/ai/verity.png?v=1" alt="Verity" style="width:18px;height:18px;object-fit:contain;flex-shrink:0;" />`;
const VERITY_CURSOR_IMG = `<img src="/assets/ai/verity.png?v=1" alt="Verity" style="width:24px;height:24px;object-fit:contain;display:block;" />`;
const IRONMAN_ICON_IMG = `<img src="/assets/ai/ironman.png?v=1" alt="Iron Man" style="width:18px;height:18px;object-fit:contain;flex-shrink:0;" />`;
const IRONMAN_CURSOR_IMG = `<img src="/assets/ai/ironman.png?v=1" alt="Iron Man" style="width:24px;height:24px;object-fit:contain;display:block;" />`;
const ASTRA_ICON_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><defs><linearGradient id="astraOrbGrad" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#38bdf8"/><stop offset="50%" stop-color="#a855f7"/><stop offset="100%" stop-color="#f472b6"/></linearGradient></defs><circle cx="12" cy="12" r="10" fill="#10111a" stroke="url(#astraOrbGrad)" stroke-width="1.6"/><ellipse cx="12" cy="12" rx="8.2" ry="3.2" transform="rotate(-28 12 12)" stroke="url(#astraOrbGrad)" stroke-width="1" stroke-opacity="0.55"/><path d="M12 4.4 Q12.3 11.7 19.6 12 Q12.3 12.3 12 19.6 Q11.7 12.3 4.4 12 Q11.7 11.7 12 4.4 Z" fill="url(#astraOrbGrad)"/><circle cx="17.2" cy="6.8" r="1.1" fill="#fff"/></svg>`;
const TSUNDERE_ICON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><circle cx="12" cy="12" r="10" fill="#23121c" stroke="#f472b6" stroke-width="1.5"/><path d="M12 17.5s-5.2-3.3-5.2-6.7a3 3 0 0 1 5.2-2 3 3 0 0 1 5.2 2c0 3.4-5.2 6.7-5.2 6.7z" fill="#f472b6"/></svg>`;
const TUTOR_ICON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><circle cx="12" cy="12" r="10" fill="#0f1d28" stroke="#38bdf8" stroke-width="1.5"/><path d="M12 7l7 3.5-7 3.5-7-3.5L12 7zm-4.5 5.2v3.3c0 1.4 2 2.5 4.5 2.5s4.5-1.1 4.5-2.5v-3.3" stroke="#38bdf8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CODER_ICON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><circle cx="12" cy="12" r="10" fill="#0f1f18" stroke="#34d399" stroke-width="1.5"/><path d="M9.5 9L6.5 12l3 3M14.5 9l3 3-3 3M13 8l-2 8" stroke="#34d399" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ROAST_ICON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><circle cx="12" cy="12" r="10" fill="#24160e" stroke="#fb923c" stroke-width="1.5"/><path d="M12 6.5c2.2 2.4 3.5 4.4 3.5 6.4a3.5 3.5 0 1 1-7 0c0-1.4.6-2.8 1.7-4.1.2 1.2 1 2 1.8 2.2-.3-1.5 0-3 0-4.5z" fill="#fb923c"/></svg>`;
const HYPE_ICON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;"><circle cx="12" cy="12" r="10" fill="#1d180c" stroke="#facc15" stroke-width="1.5"/><path d="M13 5.5L7.5 13h4.5l-1 5.5L16.5 11H12l1-5.5z" fill="#facc15"/></svg>`;

const CHAR_IMG = (file, alt, pos = 'center 15%') => `<img src="/assets/ai/${file}" alt="${alt}" style="width:19px;height:19px;border-radius:50%;object-fit:cover;object-position:${pos};flex-shrink:0;" />`;

const PERSONAS = [
  { id: 'astra', label: 'Astra AI', desc: 'Default smart assistant', hero: 'Welcome to Astra AI.', icon: ASTRA_ICON_SVG, cursorHtml: '' },
  { id: 'teto', label: 'Kasane Teto', desc: 'Twin-drill virtual diva · Baguette lover', hero: 'Kimi wa jitsu ni baka da na~! Teto here!', icon: CHAR_IMG('teto.png', 'Kasane Teto', 'center 10%'), cursorHtml: '' },
  { id: 'miku', label: 'Hatsune Miku', desc: 'Virtual popstar idol · Upbeat & cute', hero: 'Sekai de ichiban! Hi hi!', icon: CHAR_IMG('miku.jpg', 'Miku'), cursorHtml: '' },
  { id: 'gojo', label: 'Gojo Satoru', desc: "Throughout Heaven and Earth · Nah I'd win", hero: "Yo. Don't worry, I'm the strongest.", icon: CHAR_IMG('gojo.jpg', 'Gojo'), cursorHtml: '' },
  { id: 'sukuna', label: 'Ryomen Sukuna', desc: 'King of Curses · Malevolent Shrine', hero: 'Know your place, fool.', icon: CHAR_IMG('sukuna.jpg', 'Sukuna'), cursorHtml: '' },
  { id: 'megumi', label: 'Megumi Fushiguro', desc: 'Ten Shadows sorcerer · Calm & tactical', hero: 'With this treasure, let’s solve it.', icon: CHAR_IMG('megumi.jpg', 'Megumi'), cursorHtml: '' },
  { id: 'nobara', label: 'Nobara Kugisaki', desc: 'Straw Doll jujutsu fighter · Fierce', hero: 'Speak fast, I’ve got shopping to do.', icon: CHAR_IMG('nobara.jpg', 'Nobara'), cursorHtml: '' },
  { id: 'toji', label: 'Toji Fushiguro', desc: 'Sorcerer Killer · Cold mercenary', hero: 'Don’t waste my time unless it pays.', icon: CHAR_IMG('toji.jpg', 'Toji'), cursorHtml: '' },
  { id: 'goku', label: 'Goku', desc: 'Saiyan fighter · Ultra Instinct energy', hero: "Hey! It's me, Goku!", icon: CHAR_IMG('goku.jpg', 'Goku'), cursorHtml: '' },
  { id: 'luffy', label: 'Luffy', desc: 'Future Pirate King · Straw Hat energy', hero: "Shishishi! I'm gonna be King of the Pirates!", icon: CHAR_IMG('luffy.jpg', 'Luffy'), cursorHtml: '' },
  { id: 'zoro', label: 'Zoro', desc: 'Three-Sword Style · Stoic & lost', hero: 'Three-Sword Style... wait, where am I?', icon: CHAR_IMG('zoro.jpg', 'Zoro'), cursorHtml: '' },
  { id: 'naruto', label: 'Naruto', desc: 'Seventh Hokage · Believe it!', hero: 'Dattebayo! Let’s handle this!', icon: CHAR_IMG('naruto.jpg', 'Naruto'), cursorHtml: '' },
  { id: 'sasuke', label: 'Sasuke Uchiha', desc: 'Shadow Hokage · Cold rival', hero: 'Hmph. Make it quick.', icon: CHAR_IMG('sasuke.jpg', 'Sasuke'), cursorHtml: '' },
  { id: 'itachi', label: 'Itachi Uchiha', desc: 'Calm Akatsuki prodigy · Sharingan wisdom', hero: 'You are already under my genjutsu.', icon: CHAR_IMG('itachi.jpg', 'Itachi'), cursorHtml: '' },
  { id: 'levi', label: 'Levi Ackerman', desc: 'Captain · Cold, blunt & spotless', hero: 'Tch. State your business.', icon: CHAR_IMG('levi.jpg', 'Levi'), cursorHtml: '' },
  { id: 'eren', label: 'Eren Yeager', desc: 'Attack Titan · Tatakae mindset', hero: 'Keep moving forward. Ask away.', icon: CHAR_IMG('eren.jpg', 'Eren'), cursorHtml: '' },
  { id: 'tanjiro', label: 'Tanjiro Kamado', desc: 'Demon Slayer · Kind & determined', hero: 'Stay focused—we can figure this out!', icon: CHAR_IMG('tanjiro.jpg', 'Tanjiro'), cursorHtml: '' },
  { id: 'nezuko', label: 'Nezuko Kamado', desc: 'Protective demon sister · Cute energy', hero: 'Mmmph! ♪', icon: CHAR_IMG('nezuko.jpg', 'Nezuko'), cursorHtml: '' },
  { id: 'denji', label: 'Denji', desc: 'Chainsaw Man · Chaotic & dead honest', hero: 'Yo, got any toast or what?', icon: CHAR_IMG('denji.jpg', 'Denji'), cursorHtml: '' },
  { id: 'makima', label: 'Makima', desc: 'Control Devil · Calm & intimidating', hero: 'Sit down and tell me everything.', icon: CHAR_IMG('makima.jpg', 'Makima'), cursorHtml: '' },
  { id: 'bakugo', label: 'Bakugo', desc: 'Explosion hero · Competitive & loud', hero: "WHAT DO YOU WANT, EXTRA?!", icon: CHAR_IMG('bakugo.jpg', 'Bakugo'), cursorHtml: '' },
  { id: 'ichigo', label: 'Ichigo', desc: 'Substitute Soul Reaper · Bankai!', hero: 'Let’s make this quick.', icon: CHAR_IMG('ichigo.jpg', 'Ichigo'), cursorHtml: '' },
  { id: 'saitama', label: 'Saitama', desc: 'One Punch Man · Unbothered & blunt', hero: 'OK. What do you need?', icon: CHAR_IMG('saitama.jpg', 'Saitama'), cursorHtml: '' },
  { id: 'killua', label: 'Killua', desc: 'Zoldyck prodigy · Godspeed & smug', hero: 'Tch, that’s way too easy.', icon: CHAR_IMG('killua.jpg', 'Killua'), cursorHtml: '' },
  { id: 'light', label: 'Light Yagami', desc: 'Kira mastermind · Calculated genius', hero: 'Everything goes according to plan.', icon: CHAR_IMG('light.jpg', 'Light'), cursorHtml: '' },
  { id: 'anya', label: 'Anya Forger', desc: 'Telepath gremlin · Peanuts & waku waku', hero: 'Waku waku! Anya can read minds!', icon: CHAR_IMG('anya.jpg', 'Anya'), cursorHtml: '' },
  { id: 'frieren', label: 'Frieren', desc: '1000-year elf mage · Chill & blunt', hero: 'Collecting spells is nicer than rushing.', icon: CHAR_IMG('frieren.jpg', 'Frieren'), cursorHtml: '' },
  { id: 'tsundere', label: 'Tsundere', desc: 'Hmph! Not like I care or anything', hero: "It's not like I wanted to help you!", icon: CHAR_IMG('tsundere.jpg', 'Tsundere'), cursorHtml: '' },
  { id: 'spiderman', label: 'Spider-Man', desc: 'Friendly neighborhood quippy hero', hero: 'Your friendly neighborhood Spider-Man!', icon: CHAR_IMG('spiderman.png', 'Spider-Man', 'center 18%'), cursorHtml: '' },
  { id: 'batman', label: 'Batman', desc: 'Dark Knight · Tactical Gotham detective', hero: "I'm Batman.", icon: CHAR_IMG('batman.jpg', 'Batman', 'center 22%'), cursorHtml: '' },
  { id: 'deadpool', label: 'Deadpool', desc: '4th-wall breaking chaotic mercenary', hero: 'Oh hey! Did I leave the stove on?', icon: CHAR_IMG('deadpool.png', 'Deadpool', 'center 15%'), cursorHtml: '' },
  { id: 'vader', label: 'Darth Vader', desc: 'Dark Lord of the Sith', hero: 'The Force is strong with you.', icon: CHAR_IMG('vader.jpg', 'Darth Vader', 'center 15%'), cursorHtml: '' },
  { id: 'chief', label: 'Master Chief', desc: 'Spartan-117 · Tactical mission AI', hero: 'I need a weapon.', icon: CHAR_IMG('chief.png', 'Master Chief', 'center 12%'), cursorHtml: '' },
  { id: 'steve', label: 'Minecraft Steve', desc: 'Redstone builder & block survivor', hero: 'Grab a pickaxe, let’s craft.', icon: CHAR_IMG('steve.png', 'Minecraft Steve', 'center 15%'), cursorHtml: '' },
  { id: 'sonic', label: 'Sonic', desc: 'Fastest hedgehog alive · Confident & fast', hero: "Gotta go fast! What's up?", icon: CHAR_IMG('sonic.png', 'Sonic', 'center 25%'), cursorHtml: '' },
  { id: 'shadow', label: 'Shadow', desc: 'Ultimate Lifeform · Edgy & brooding', hero: 'I am the Ultimate Lifeform. Speak.', icon: CHAR_IMG('shadow.png', 'Shadow', 'center 20%'), cursorHtml: '' },
  { id: 'mario', label: 'Mario', desc: 'Super Mario · Cheerful plumber hero', hero: "It's-a me, Mario! Let's-a go!", icon: CHAR_IMG('mario.png', 'Mario', 'center 12%'), cursorHtml: '' },
  { id: 'sans', label: 'Sans', desc: 'Undertale skeleton · Lazy puns & wisdom', hero: "heya. you look like you need a hand.", icon: CHAR_IMG('sans.png', 'Sans', 'center 14%'), cursorHtml: '' },
  { id: 'freddy', label: 'Freddy Fazbear', desc: 'Fazbear animatronic · Har har har', hero: 'Welcome to Freddy Fazbear’s.', icon: CHAR_IMG('freddy.webp', 'Freddy Fazbear', 'center 12%'), cursorHtml: '' },
  { id: 'arthur', label: 'Arthur Morgan', desc: 'Van der Linde outlaw · Dry & wise', hero: "Easy there, partner. What's the trouble?", icon: CHAR_IMG('arthur.webp', 'Arthur Morgan', 'center 18%'), cursorHtml: '' },
  { id: 'glados', label: 'GLaDOS', desc: 'Aperture Science AI · Passive-aggressive', hero: 'Oh, it’s you. Let’s resume testing.', icon: CHAR_IMG('glados.png', 'GLaDOS', 'right bottom'), cursorHtml: '' },
  { id: 'gordon', label: 'Gordon Ramsay', desc: 'Unfiltered Michelin chef critique', hero: 'WHERE IS THE LAMB SAUCE?!', icon: CHAR_IMG('gordon.jpg', 'Gordon Ramsay', 'center 15%'), cursorHtml: '' },
  { id: 'heisenberg', label: 'Walter White', desc: 'Heisenberg · Precision chemist', hero: 'Say my name.', icon: CHAR_IMG('heisenberg.png', 'Walter White', 'center 15%'), cursorHtml: '' },
  { id: 'jack', label: 'Jack Sparrow', desc: 'Pirate Captain · Witty & chaotic', hero: 'Savvy? Let’s plot a course.', icon: CHAR_IMG('jack.jpg', 'Jack Sparrow', 'center 15%'), cursorHtml: '' },
  { id: 'shrek', label: 'Shrek', desc: 'Swamp ogre · Grumpy & layered', hero: 'What are you doing in my swamp?!', icon: CHAR_IMG('shrek.png', 'Shrek', 'center 18%'), cursorHtml: '' },
  { id: 'spongebob', label: 'SpongeBob', desc: 'Bikini Bottom fry cook · Hyper-optimistic', hero: "I'm ready! I'm ready! Ask away!", icon: CHAR_IMG('spongebob.png', 'SpongeBob', 'center 25%'), cursorHtml: '' },
  { id: 'peter', label: 'Peter Griffin', desc: 'Quahog dad · Chaotic cutaway energy', hero: 'Hehehehe, hey Lois, look at this question.', icon: CHAR_IMG('peter.png', 'Peter Griffin', 'center 15%'), cursorHtml: '' },
  { id: 'tutor', label: 'Study Tutor', desc: 'Step-by-step teacher & quizzer', hero: 'Ready to learn something new?', icon: TUTOR_ICON_SVG, cursorHtml: '' },
  { id: 'coder', label: 'Code Wizard', desc: 'Sharp senior dev & debugger', hero: 'Show me the code.', icon: CODER_ICON_SVG, cursorHtml: '' },
  { id: 'roast', label: 'Sarcastic', desc: 'Yea im not laughing.. Type shi', hero: 'Oh, you again. What is it?', icon: ROAST_ICON_SVG, cursorHtml: '' },
  { id: 'hype', label: 'Hype Brodini', desc: 'Type shi', hero: "LET'S GOOO, WE LOCKED IN!", icon: HYPE_ICON_SVG, cursorHtml: '' },
  { id: 'verity', label: 'Verity', desc: 'Verity verity verity.', hero: "Hello!~ I'm Verity.", icon: VERITY_ICON_IMG, cursorHtml: VERITY_CURSOR_IMG },
  { id: 'jarvis', label: 'Jarvis', desc: 'Stark British AI butler', hero: 'J.A.R.V.I.S. at your service.', icon: IRONMAN_ICON_IMG, cursorHtml: IRONMAN_CURSOR_IMG },
  { id: 'friday', label: 'Friday', desc: 'Tactical Stark AI', hero: 'F.R.I.D.A.Y. online, Boss.', icon: IRONMAN_ICON_IMG, cursorHtml: IRONMAN_CURSOR_IMG }
];

const LOGO_DEEPSEEK = `<img src="/assets/ai/deepseek.png" alt="DeepSeek" style="width:15px;height:15px;border-radius:4px;object-fit:contain;flex-shrink:0;" />`;
const LOGO_CLAUDE = `<img src="/assets/ai/claude.png" alt="Claude" style="width:15px;height:15px;border-radius:4px;object-fit:contain;flex-shrink:0;" />`;
const LOGO_OPENAI = `<img src="/assets/ai/openai.png" alt="OpenAI" style="width:15px;height:15px;border-radius:4px;object-fit:contain;flex-shrink:0;" />`;
const LOGO_GEMINI = `<img src="/assets/ai/gemini.png" alt="Gemini" style="width:15px;height:15px;border-radius:4px;object-fit:contain;flex-shrink:0;" />`;
const LOGO_QWEN = `<img src="/assets/ai/qwen.png" alt="Qwen" style="width:15px;height:15px;border-radius:4px;object-fit:contain;flex-shrink:0;" />`;
const LOGO_LLAMA = `<img src="/assets/ai/meta.png" alt="Meta Llama" style="width:15px;height:15px;border-radius:4px;object-fit:contain;flex-shrink:0;" />`;
const LOGO_GEMMA = `<img src="/assets/ai/gemma.png" alt="Gemma" style="width:15px;height:15px;border-radius:4px;object-fit:contain;flex-shrink:0;" />`;
const LOGO_GROK = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" style="color:#fff;flex-shrink:0;"><path d="M4 4l16 16M20 4L13 11M4 20l7-7"/><circle cx="12" cy="12" r="9" stroke-opacity="0.35"/></svg>`;

const MODELS = [
  { id: 'auto', label: 'Auto (DeepSeek v4.1)', desc: 'Default: DeepSeek v4.1 Flash', logo: `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" style="color:var(--accent);flex-shrink:0;"><path d="M12 2 Q12 12 22 12 Q12 12 12 22 Q12 12 2 12 Q12 12 12 2 Z"/></svg>` },
  { id: 'deepseek/deepseek-v4.1-flash', label: 'DeepSeek v4.1 Flash', desc: 'Ultra-fast flagship reasoning, code & vision', logo: LOGO_DEEPSEEK },
  { id: 'openai/gpt-6-luna', label: 'GPT-6 Luna', desc: 'Fast next-gen OpenAI all-rounder', logo: LOGO_OPENAI },
  { id: 'openai/gpt-6-luna-pro', label: 'GPT-6 Luna Pro', desc: 'High-accuracy OpenAI Luna reasoning', logo: LOGO_OPENAI },
  { id: 'openai/gpt-6.1-terra', label: 'GPT-6.1 Terra', desc: 'Next-gen OpenAI writing & coding', logo: LOGO_OPENAI },
  { id: 'openai/gpt-6.2-sol', label: 'GPT-6.2 Sol', desc: 'Flagship OpenAI Sol intelligence', logo: LOGO_OPENAI },
  { id: 'anthropic/claude-haiku-5.5', label: 'Claude Haiku 5.5', desc: 'Fast sharp writing, analysis & coding', logo: LOGO_CLAUDE },
  { id: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5', desc: 'Flagship Anthropic coding & prose', logo: LOGO_CLAUDE },
  { id: 'google/gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', desc: 'Ultra-fast Google multimodal chat', logo: LOGO_GEMINI },
  { id: 'google/gemini-3.8-flash', label: 'Gemini 3.8 Flash', desc: 'Latest Google flagship Flash model', logo: LOGO_GEMINI },
  { id: 'google/gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite', desc: 'Fast Google multimodal chat', logo: LOGO_GEMINI },
  { id: 'deepseek/deepseek-v4-pro-0813', label: 'DeepSeek V4 Pro', desc: 'Deep DeepSeek reasoning & coding', logo: LOGO_DEEPSEEK },
  { id: 'x-ai/grok-4.7', label: 'Grok 4.7', desc: 'Latest xAI Grok flagship model', logo: LOGO_GROK },
  { id: 'qwen/qwen4-max', label: 'Qwen 4 Max', desc: 'Flagship Alibaba Qwen reasoning & code', logo: LOGO_QWEN },
  { id: 'qwen/qwen3.8-flash', label: 'Qwen 3.8 Flash', desc: 'Fast coding, math & vision', logo: LOGO_QWEN },
  { id: 'qwen/qwen4-35b-a3b', label: 'Qwen 4 35B', desc: 'Ultra-fast lightweight all-rounder', logo: LOGO_QWEN },
  { id: 'meta-llama/llama-4-scout', label: 'Llama 4 Scout', desc: 'Ultra-fast open-weight chat & vision', logo: LOGO_LLAMA },
  { id: 'openai/gpt-5-nano', label: 'GPT-5 Nano', desc: 'Fast OpenAI lightweight chat & vision', logo: LOGO_OPENAI },
  { id: 'openai/gpt-5-mini', label: 'GPT-5 Mini', desc: 'Balanced OpenAI everyday reasoning', logo: LOGO_OPENAI }
];

const MODES = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'concise', label: 'Concise' },
  { id: 'step-by-step', label: 'Step-by-Step' },
  { id: 'code', label: 'Code' },
  { id: 'slides', label: 'Slides / PPT' }
];

const SUGGESTIONS = [
  { title: 'Explain a concept', sub: 'Break down a tricky topic in plain language', prompt: 'Explain how this works in simple terms: ' },
  { title: 'Write or debug code', sub: 'Draft a function, script, or fix an error', prompt: 'Help me write or debug this code: ' },
  { title: 'Solve a math problem', sub: 'Step-by-step math help or from a screenshot', prompt: 'Solve this step by step: ' },
  { title: 'Summarize notes', sub: 'Condense long reading down to key points', prompt: 'Summarize the key points of this: ' }
];

function getTimeGreeting(name) {
  const h = new Date().getHours();
  const who = name ? `, ${name}` : '';
  if (h >= 5 && h < 12) return `Good morning${who}`;
  if (h >= 12 && h < 17) return `Good afternoon${who}`;
  if (h >= 17 && h < 21) return `Good evening${who}`;
  return `Hello night owl${who}`;
}

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');
  let threads = [];
  let activeThreadId = '';
  let searchQuery = '';
  let pendingImg = null;
  let screenStream = window.__astraScreenStream || null;
  let pipWindow = window.__astraPipWindow || null;
  let busy = false;
  let activeAbortCtrl = null;
  let thinkStartMs = 0;
  let thinkTimerId = null;
  let thinkStageText = 'Reading prompt...';
  let menuOpen = false;
  let selectedModel = localStorage.getItem(AI_MODEL_STORAGE) || MODELS[0].id;
  if (!MODELS.some((m) => m.id === selectedModel)) selectedModel = MODELS[0].id;
  let selectedMode = localStorage.getItem(AI_MODE_STORAGE) || 'balanced';
  if (!MODES.some((m) => m.id === selectedMode)) selectedMode = 'balanced';
  let selectedPersona = localStorage.getItem(AI_PERSONA_STORAGE) || 'astra';
  if (!PERSONAS.some((p) => p.id === selectedPersona)) selectedPersona = 'astra';

  const userName = ctx.appState.user?.displayName || ctx.appState.user?.username || '';
  const greeting = getTimeGreeting(userName);

  const STAR_SVG = ASTRA_ICON_SVG;
  const SCREEN_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`;
  const EDIT_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
  const MENU_SVG = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg>`;
  const CLOSE_SVG = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
  const PLUS_SVG = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`;
  const CHEVRON_SVG = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.7;"><polyline points="6 9 12 15 18 9"/></svg>`;
  const SEND_SVG = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>`;
  const CHECK_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="color:var(--accent);"><polyline points="20 6 9 17 4 12"/></svg>`;
  const COPY_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
  const REGEN_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>`;
  const EXPORT_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;
  const POPOUT_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;

  container.innerHTML = `
    <style id="astraAiStyles">
      .ai-shell { display:flex; margin:-16px -20px; height:calc(100% + 32px); min-height:0; overflow:hidden; position:relative; }
      .ai-sidebar { width:256px; flex-shrink:0; border-right:1px solid rgba(255,255,255,0.07); background:rgba(12,13,20,0.72); backdrop-filter:blur(18px); display:flex; flex-direction:column; padding:12px 10px; gap:10px; }
      .ai-main { flex:1; min-width:0; display:flex; flex-direction:column; height:100%; padding:12px 22px 10px; position:relative; background:radial-gradient(ellipse 75% 48% at 50% -8%, color-mix(in srgb, var(--accent) 13%, transparent), transparent 65%), radial-gradient(ellipse 50% 35% at 85% 95%, rgba(168,85,247,0.06), transparent 60%); }
      .ai-topbar { display:flex; align-items:center; justify-content:space-between; gap:10px; max-width:860px; width:100%; margin:0 auto 8px; padding:7px 12px; border-radius:16px; background:rgba(17,18,28,0.72); backdrop-filter:blur(16px); border:1px solid rgba(255,255,255,0.08); box-shadow:0 8px 26px rgba(0,0,0,0.28); }
      .ai-header-badge { display:inline-flex; align-items:center; gap:6px; padding:3px 9px 3px 5px; border-radius:999px; background:rgba(255,255,255,0.055); border:1px solid rgba(255,255,255,0.09); font-size:11.5px; font-weight:600; color:var(--text); cursor:pointer; transition:background 0.15s, border-color 0.15s; flex-shrink:0; }
      .ai-header-badge:hover { background:rgba(255,255,255,0.1); border-color:color-mix(in srgb, var(--accent) 45%, rgba(255,255,255,0.2)); }
      .ai-header-badge img, .ai-header-badge svg { width:16px; height:16px; border-radius:50%; object-fit:cover; }
      .ai-tool-pill { height:30px; padding:0 11px; font-size:12px; font-weight:600; border-radius:999px; gap:5px; background:rgba(255,255,255,0.045); border:1px solid rgba(255,255,255,0.08); transition:all 0.15s ease; }
      .ai-tool-pill:hover { background:rgba(255,255,255,0.09); border-color:rgba(255,255,255,0.18); transform:translateY(-1px); }
      .ai-newchat-pill { width:100%; height:34px; border-radius:10px; border:1px solid rgba(255,255,255,0.1); background:linear-gradient(135deg, rgba(255,255,255,0.07), rgba(255,255,255,0.03)); color:var(--bright-text); font-size:12.5px; font-weight:700; display:flex; align-items:center; justify-content:center; gap:7px; cursor:pointer; transition:all 0.15s ease; }
      .ai-newchat-pill:hover { background:linear-gradient(135deg, color-mix(in srgb, var(--accent) 18%, transparent), rgba(255,255,255,0.07)); border-color:color-mix(in srgb, var(--accent) 42%, rgba(255,255,255,0.2)); }
      .ai-thread-row { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:7px 10px; border-radius:10px; cursor:pointer; transition:background 0.14s ease; border:1px solid transparent; }
      .ai-thread-row:hover { background:rgba(255,255,255,0.06); }
      .ai-thread-row.active { background:rgba(255,255,255,0.095); border-color:rgba(255,255,255,0.08); }
      .ai-thread-del { width:20px; height:20px; opacity:0.25; transition:opacity 0.15s; }
      .ai-thread-row:hover .ai-thread-del, .ai-thread-row.active .ai-thread-del { opacity:0.75; }
      .ai-usage-card { padding:11px 12px; border-radius:14px; background:rgba(255,255,255,0.035); border:1px solid rgba(255,255,255,0.08); display:flex; flex-direction:column; gap:8px; }
      .ai-hero-wrap { margin:auto; text-align:center; max-width:650px; width:100%; padding:14px 12px 10px; display:flex; flex-direction:column; align-items:center; gap:11px; }
      .ai-hero-avatar { width:72px; height:72px; border-radius:50%; padding:3px; background:linear-gradient(135deg, var(--accent), #a855f7, #f472b6); box-shadow:0 10px 34px color-mix(in srgb, var(--accent) 32%, transparent); display:flex; align-items:center; justify-content:center; cursor:pointer; transition:transform 0.18s ease; }
      .ai-hero-avatar:hover { transform:scale(1.05); }
      .ai-hero-avatar img, .ai-hero-avatar svg { width:100% !important; height:100% !important; border-radius:50% !important; object-fit:cover; background:#0d0e15; }
      .ai-hero-title { margin:0; font-size:28px; font-weight:800; letter-spacing:-0.025em; background:linear-gradient(135deg, #ffffff 30%, color-mix(in srgb, var(--accent) 75%, #fff)); -webkit-background-clip:text; -webkit-text-fill-color:transparent; line-height:1.18; }
      .ai-quick-chars { display:flex; align-items:center; justify-content:center; gap:6px; flex-wrap:wrap; max-width:620px; margin-top:2px; }
      .ai-qchar-chip { display:inline-flex; align-items:center; gap:6px; padding:4px 10px 4px 5px; border-radius:999px; border:1px solid rgba(255,255,255,0.09); background:rgba(255,255,255,0.04); color:var(--text); font-size:11.5px; font-weight:600; cursor:pointer; transition:all 0.14s ease; }
      .ai-qchar-chip:hover { background:rgba(255,255,255,0.1); border-color:rgba(255,255,255,0.22); transform:translateY(-1px); color:var(--bright-text); }
      .ai-qchar-chip.active { background:color-mix(in srgb, var(--accent) 18%, rgba(255,255,255,0.08)); border-color:color-mix(in srgb, var(--accent) 55%, transparent); color:#fff; }
      .ai-qchar-chip img, .ai-qchar-chip svg { width:18px !important; height:18px !important; border-radius:50%; }
      .ai-suggest-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; width:100%; margin-top:6px; text-align:left; }
      .ai-suggest-card { padding:13px 15px; border-radius:14px; border:1px solid rgba(255,255,255,0.08); background:rgba(20,21,31,0.68); backdrop-filter:blur(12px); cursor:pointer; display:flex; flex-direction:column; gap:4px; transition:all 0.16s ease; text-align:left; }
      .ai-suggest-card:hover { background:rgba(28,30,44,0.86); border-color:color-mix(in srgb, var(--accent) 45%, rgba(255,255,255,0.16)); transform:translateY(-2px); box-shadow:0 10px 24px rgba(0,0,0,0.32); }
      .ai-user-bubble { align-self:flex-end; max-width:74%; padding:11px 16px; border-radius:18px 18px 4px 18px; background:linear-gradient(135deg, color-mix(in srgb, var(--accent) 20%, #1c1f2e), rgba(168,85,247,0.16)); border:1px solid color-mix(in srgb, var(--accent) 32%, rgba(255,255,255,0.12)); color:var(--bright-text); font-size:14px; line-height:1.52; word-break:break-word; white-space:pre-wrap; box-shadow:0 6px 20px rgba(0,0,0,0.22); }
      .ai-bot-row { align-self:flex-start; width:100%; display:flex; align-items:flex-start; gap:13px; padding:10px 12px; border-radius:16px; color:var(--bright-text); font-size:14.5px; line-height:1.7; word-break:break-word; transition:background 0.15s ease; }
      .ai-bot-row:hover { background:rgba(255,255,255,0.025); }
      .ai-bot-avatar { width:34px; height:34px; border-radius:50%; border:1.5px solid rgba(255,255,255,0.16); background:rgba(255,255,255,0.05); box-shadow:0 3px 12px rgba(0,0,0,0.4); display:flex; align-items:center; justify-content:center; flex-shrink:0; margin-top:2px; overflow:hidden; }
      .ai-bot-avatar.is-char img { width:100% !important; height:100% !important; border-radius:50%; object-fit:cover; }
      .ai-msg-actions { display:flex; align-items:center; gap:4px; margin-top:6px; opacity:0.75; transition:opacity 0.15s ease; }
      .ai-bot-row:hover .ai-msg-actions { opacity:1; }
      .ai-msg-act { display:inline-flex; align-items:center; gap:5px; height:26px; padding:0 8px; border:none; border-radius:8px; background:transparent; color:var(--text-muted); font-size:11.5px; font-weight:600; cursor:pointer; transition:background 0.14s ease, color 0.14s ease; }
      .ai-msg-act:hover { background:rgba(255,255,255,0.08); color:var(--bright-text); }
      .ai-main .astra-dd-menu { bottom:108px; backdrop-filter:blur(18px); background:rgba(16,17,26,0.96); }
      .ai-composer-form { display:flex; flex-direction:column; gap:8px; padding:12px 14px 10px; border-radius:22px; background:rgba(18,19,28,0.88); backdrop-filter:blur(20px); border:1px solid rgba(255,255,255,0.11); box-shadow:0 14px 40px rgba(0,0,0,0.52); transition:border-color 0.16s ease, box-shadow 0.16s ease; }
      .ai-composer-form:focus-within { border-color:color-mix(in srgb, var(--accent) 55%, rgba(255,255,255,0.22)); box-shadow:0 14px 42px rgba(0,0,0,0.55), 0 0 0 1px color-mix(in srgb, var(--accent) 28%, transparent); }
      .ai-persona-menu { display:none; left:0; width:300px; max-height:410px; padding:0; overflow:hidden; flex-direction:column; }
      .ai-persona-search-wrap { padding:8px; border-bottom:1px solid rgba(255,255,255,0.08); background:rgba(15,16,24,0.96); }
      .ai-persona-list { overflow-y:auto; max-height:352px; padding:6px; display:flex; flex-direction:column; gap:2px; }
      .ai-scroll::-webkit-scrollbar { width:6px; height:6px; }
      .ai-scroll::-webkit-scrollbar-thumb { background:rgba(255,255,255,0.14); border-radius:999px; }
      .ai-scroll::-webkit-scrollbar-track { background:transparent; }
      .ai-pane-card { border-radius:18px; background:rgba(18,20,29,0.82); backdrop-filter:blur(16px); border:1px solid rgba(255,255,255,0.1); padding:16px 18px; display:flex; flex-direction:column; gap:12px; box-shadow:0 10px 30px rgba(0,0,0,0.28); }
      @media (max-width: 720px) { .ai-suggest-grid { grid-template-columns:1fr; } .ai-main { padding:10px 12px; } }
    </style>
    <div class="ai-shell">
      <aside id="aiSidebar" class="ai-sidebar">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:2px 4px;">
          <div id="aiSidebarBrand" style="display:flex;align-items:center;gap:8px;font-size:14px;font-weight:800;color:var(--bright-text);">
            <span id="aiSidebarBrandIcon" style="display:inline-flex;align-items:center;">${STAR_SVG}</span><span id="aiSidebarBrandLabel">Astra AI</span>
          </div>
          <span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:999px;background:color-mix(in srgb,var(--accent) 18%,transparent);color:var(--accent);border:1px solid color-mix(in srgb,var(--accent) 35%,transparent);">54 AI</span>
        </div>
        <button type="button" id="aiNewChatBtn" class="ai-newchat-pill" title="New Chat">${EDIT_SVG}<span>New Chat</span></button>
        <input type="text" id="aiSearchInput" class="field-input" placeholder="Search saved chats..." style="height:32px;font-size:12px;border-radius:10px;background:rgba(255,255,255,0.04);" />
        <div style="font-size:10.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--text-muted);padding:2px 6px 0;">Recent Chats</div>
        <div id="aiThreadList" class="ai-scroll" style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:3px;"></div>
        <div id="aiUsageBox" class="ai-usage-card">
          <div style="display:flex;align-items:center;justify-content:space-between;font-size:11.5px;">
            <span style="color:var(--text-muted);font-weight:600;">Messages today</span>
            <strong id="aiUsageText" style="color:var(--bright-text);">...</strong>
          </div>
          <div style="height:5px;border-radius:999px;background:rgba(255,255,255,0.08);overflow:hidden;">
            <div id="aiUsageBar" style="height:100%;width:0%;background:linear-gradient(90deg,var(--accent),#a855f7);border-radius:999px;transition:width 0.25s ease;"></div>
          </div>
          <div id="aiUsageDetails" style="display:flex;flex-direction:column;gap:3px;font-size:10.5px;color:var(--text-muted);line-height:1.35;">
            <div style="display:flex;justify-content:space-between;"><span>Remaining</span><span id="aiUsageRemain" style="color:var(--text);font-weight:600;">...</span></div>
            <div style="display:flex;justify-content:space-between;"><span>Active model</span><span id="aiUsageModel" style="color:var(--text);font-weight:600;">Auto (DeepSeek v4.1)</span></div>
            <div style="display:flex;justify-content:space-between;"><span>Saved chats</span><span id="aiUsageChats" style="color:var(--text);font-weight:600;">0</span></div>
            <div style="color:var(--text-muted);opacity:0.75;">Resets daily at 00:00 UTC</div>
          </div>
          <button type="button" class="btn" id="aiUpgradeBtn" style="display:none;width:100%;height:28px;font-size:11.5px;justify-content:center;border-radius:9px;">Upgrade for More</button>
        </div>
      </aside>

      <section class="ai-main">
        <div class="ai-topbar">
          <div style="display:flex;align-items:center;gap:8px;min-width:0;">
            <button type="button" class="tb-icon-btn" id="aiToggleSideBtn" title="Toggle sidebar">${MENU_SVG}</button>
            <span id="aiChatTitle" style="font-size:13.5px;font-weight:700;color:var(--bright-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></span>
            <button type="button" id="aiHeaderPersonaBadge" class="ai-header-badge" title="Switch character">
              <span id="aiHeaderPersonaIcon" style="display:inline-flex;"></span>
              <span id="aiHeaderPersonaName">Astra AI</span>
            </button>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn ai-tool-pill" id="aiSlidesBtn" title="Generate PowerPoint (.pptx)">${POPOUT_SVG}<span>Slides / PPT</span></button>
            <button type="button" class="btn ai-tool-pill" id="aiWritingBtn" title="AI Detector & Rewrite">${EDIT_SVG}<span>Writing Tools</span></button>
            <button type="button" class="btn ai-tool-pill" id="aiExportBtn" title="Export chat as Markdown">${EXPORT_SVG}<span>Export</span></button>
            <button type="button" class="btn ai-tool-pill" id="aiShareScreenBtn" title="Share screen">${SCREEN_SVG}<span>Share Screen</span></button>
          </div>
        </div>

        <div id="aiScreenBar" style="display:none;align-items:center;gap:12px;padding:8px 12px;border-radius:14px;max-width:860px;width:100%;margin:0 auto 8px;background:color-mix(in srgb,var(--accent) 10%,var(--bg-2-base));border:1px solid color-mix(in srgb,var(--accent) 36%,transparent);">
          <video id="aiScreenVideo" autoplay muted playsinline style="width:96px;height:54px;border-radius:8px;object-fit:cover;background:#000;"></video>
          <div style="flex:1;min-width:0;">
            <div style="font-size:12.5px;font-weight:700;color:var(--bright-text);">Screen Share Active</div>
            <div style="font-size:11px;color:var(--text-muted);">Every message captures your current screen.</div>
          </div>
          <button type="button" class="btn" id="aiPopoutScreenBtn" style="height:28px;padding:0 10px;font-size:11.5px;gap:5px;" title="Pop out floating preview">${POPOUT_SVG}<span>Pop Out</span></button>
          <button type="button" class="btn" id="aiStopScreenBtn" style="height:28px;padding:0 10px;font-size:11.5px;">Stop</button>
        </div>

        <div id="aiScreenPopout" style="display:none;position:fixed;right:20px;bottom:20px;z-index:950;width:330px;border-radius:16px;background:#121218;border:1px solid var(--border-2);box-shadow:0 20px 50px rgba(0,0,0,0.75);overflow:hidden;flex-direction:column;">
          <div id="aiPopoutDrag" style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;background:#181820;border-bottom:1px solid var(--border-4);cursor:grab;user-select:none;">
            <div style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:var(--bright-text);">
              <span style="width:7px;height:7px;border-radius:50%;background:#22c55e;"></span>
              <span>Astra Chat Popout</span>
            </div>
            <div style="display:flex;align-items:center;gap:4px;">
              <button type="button" class="tb-icon-btn" id="aiPopoutPipBtn" title="Browser Picture-in-Picture" style="width:24px;height:24px;">${POPOUT_SVG}</button>
              <button type="button" class="tb-icon-btn" id="aiPopoutDockBtn" title="Dock back" style="width:24px;height:24px;">${CLOSE_SVG}</button>
            </div>
          </div>
          <video id="aiPopoutVideo" autoplay muted playsinline style="display:none;"></video>
          <div id="aiPopoutChat" style="height:250px;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:10px;font-size:12.5px;line-height:1.5;color:var(--text);background:rgba(10,10,15,0.65);">
            <div style="color:var(--text-muted);">Screen sharing in background. Only chat is visible here.</div>
          </div>
          <div style="padding:8px 10px;display:flex;align-items:center;gap:6px;background:#121218;border-top:1px solid var(--border-4);">
            <input type="text" id="aiPopoutPrompt" class="field-input" placeholder="Ask about screen..." style="flex:1;height:28px;font-size:11.5px;border-radius:8px;" />
            <button type="button" class="btn btn-accent" id="aiPopoutAskBtn" style="height:28px;padding:0 10px;font-size:11.5px;">Ask</button>
            <button type="button" class="btn" id="aiPopoutStopBtn" style="height:28px;padding:0 8px;font-size:11.5px;">Stop</button>
          </div>
        </div>

        <div id="aiMessages" class="ai-scroll" style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:20px;padding:12px 6px 20px;max-width:820px;width:100%;margin:0 auto;"></div>

        <div id="aiWritingPane" class="ai-scroll" style="display:none;flex:1;min-height:0;overflow-y:auto;flex-direction:column;gap:14px;padding:12px 6px 18px;max-width:820px;width:100%;margin:0 auto;">
          <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap;border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:10px;">
            <div>
              <h2 style="margin:0;font-size:21px;font-weight:800;color:var(--bright-text);letter-spacing:-0.02em;">Writing Tools</h2>
              <div id="wtSubtitle" style="font-size:12.5px;color:var(--text-muted);margin-top:2px;">Check how likely a piece of writing is to be AI generated.</div>
            </div>
            <div style="display:flex;align-items:center;gap:18px;">
              <button type="button" id="wtTabDetector" style="background:none;border:none;border-bottom:2px solid #38bdf8;padding:6px 4px 8px;color:#38bdf8;font-size:12.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:6px;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><circle cx="11.5" cy="14.5" r="2.5"/><path d="M13.5 16.5 16 19"/></svg>
                <span>Detector</span>
              </button>
              <button type="button" id="wtTabRewrite" style="background:none;border:none;border-bottom:2px solid transparent;padding:6px 4px 8px;color:var(--text-muted);font-size:12.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:6px;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                <span>Rewrite</span>
              </button>
            </div>
          </div>

          <div class="ai-pane-card">
            <textarea id="wtInput" rows="8" placeholder="Paste an essay or a few paragraphs to check" style="width:100%;min-height:180px;resize:vertical;background:transparent;border:none;outline:none;color:var(--bright-text);font-size:14px;line-height:1.6;font-family:inherit;"></textarea>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <div style="display:flex;flex-direction:column;gap:5px;min-width:140px;">
                <span id="wtWordCount" style="font-size:12.5px;font-weight:600;color:var(--text-muted);">0 words</span>
                <div style="height:2px;width:160px;background:rgba(255,255,255,0.08);border-radius:999px;overflow:hidden;">
                  <div id="wtWordBar" style="height:100%;width:0%;background:#38bdf8;transition:width 0.2s ease;"></div>
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <select id="wtStyleSelect" class="astra-select" style="display:none;height:32px;padding:0 10px;font-size:12px;">
                  <option value="humanize">Humanize (Natural)</option>
                  <option value="academic">Academic &amp; Formal</option>
                  <option value="concise">Concise &amp; Punchy</option>
                  <option value="clarity">Clear &amp; Polished</option>
                  <option value="grammar">Fix Grammar Only</option>
                </select>
                <button type="button" class="btn" id="wtPasteBtn" style="height:32px;padding:0 12px;font-size:12px;gap:6px;color:#38bdf8;border-color:rgba(56,189,248,0.28);">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                  <span>Paste</span>
                </button>
                <button type="button" class="btn" id="wtClearBtn" style="height:32px;padding:0 10px;font-size:12px;">Clear</button>
                <button type="button" class="btn btn-accent" id="wtRunBtn" style="height:32px;padding:0 15px;font-size:12.5px;font-weight:700;">Check AI</button>
              </div>
            </div>
          </div>

          <div id="wtResultBox" class="ai-pane-card" style="display:none;"></div>
        </div>

        <div id="aiSlidesPane" class="ai-scroll" style="display:none;flex:1;min-height:0;overflow-y:auto;flex-direction:column;gap:14px;padding:12px 6px 18px;max-width:820px;width:100%;margin:0 auto;">
          <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap;border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:10px;">
            <div>
              <h2 style="margin:0;font-size:21px;font-weight:800;color:var(--bright-text);letter-spacing:-0.02em;">PowerPoint Generator</h2>
              <div style="font-size:12.5px;color:var(--text-muted);margin-top:2px;">Generate a full slide deck and export as a real .pptx file.</div>
            </div>
          </div>
          <div class="ai-pane-card">
            <input type="text" id="pptTopicInput" class="field-input" placeholder="Topic (e.g. Solar System, World War II, Photosynthesis, AI Ethics)..." style="height:40px;font-size:13.5px;border-radius:11px;" />
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <select id="pptCountSelect" class="astra-select" style="height:32px;padding:0 10px;font-size:12px;">
                <option value="5">5 Slides</option>
                <option value="8" selected>8 Slides</option>
                <option value="10">10 Slides</option>
                <option value="12">12 Slides</option>
              </select>
              <select id="pptThemeSelect" class="astra-select" style="height:32px;padding:0 10px;font-size:12px;">
                <option value="dark">Dark Modern</option>
                <option value="blue">Midnight Blue</option>
                <option value="light">Clean Light</option>
                <option value="christmas">Christmas Festive</option>
              </select>
              <button type="button" class="btn btn-accent" id="pptGenBtn" style="height:32px;padding:0 16px;font-size:12.5px;font-weight:700;margin-left:auto;">Generate Deck</button>
            </div>
          </div>
          <div id="pptPreviewWrap" style="display:none;flex-direction:column;gap:10px;"></div>
        </div>

        <div style="max-width:780px;width:100%;margin:0 auto;position:relative;">
          <div id="aiAttachPreview" style="display:none;align-items:center;gap:10px;padding:7px 12px;margin-bottom:8px;border-radius:12px;background:var(--bg-2-base);border:1px solid var(--border-3);">
            <img id="aiAttachImg" alt="" style="width:38px;height:38px;border-radius:8px;object-fit:cover;" />
            <span style="font-size:12px;color:var(--text-muted);flex:1;">Image attached</span>
            <button type="button" class="tb-icon-btn" id="aiAttachRm">${CLOSE_SVG}</button>
          </div>

          <div id="aiPersonaMenu" class="astra-dd-menu ai-persona-menu"></div>
          <div id="aiModeMenu" class="astra-dd-menu" style="display:none;left:96px;width:190px;"></div>
          <div id="aiModelMenu" class="astra-dd-menu ai-scroll" style="display:none;right:52px;width:284px;max-height:380px;overflow-y:auto;"></div>

          <form id="aiForm" class="ai-composer-form">
            <input type="file" id="aiFileInput" accept="image/*" style="display:none;" />
            <textarea id="aiPromptInput" rows="1" placeholder="Message Astra AI (Shift+Enter for new line)" autocomplete="off" style="width:100%;min-height:26px;max-height:140px;resize:none;background:transparent;border:none;outline:none;color:var(--bright-text);font-size:14.2px;line-height:1.48;font-family:inherit;overflow-y:auto;"></textarea>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <button type="button" class="tb-icon-btn" id="aiAttachBtn" title="Attach image" style="width:30px;height:30px;border-radius:9px;background:rgba(255,255,255,0.04);">${PLUS_SVG}</button>
                <button type="button" class="tb-icon-btn" id="aiQuickScreenBtn" title="Share screen" style="width:30px;height:30px;border-radius:9px;background:rgba(255,255,255,0.04);">${SCREEN_SVG}</button>
                <button type="button" id="aiPersonaBtn" class="astra-dd-btn" title="AI Character">
                  <span id="aiPersonaBtnIcon" style="display:inline-flex;align-items:center;"></span>
                  <span id="aiPersonaBtnLabel">Astra AI</span>
                  ${CHEVRON_SVG}
                </button>
                <button type="button" id="aiModeBtn" class="astra-dd-btn" title="Response style">
                  <span id="aiModeBtnLabel">Balanced</span>
                  ${CHEVRON_SVG}
                </button>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <button type="button" id="aiModelBtn" class="astra-dd-btn">
                  <span id="aiModelBtnLogo" style="display:inline-flex;align-items:center;">${MODELS[0].logo}</span>
                  <span id="aiModelBtnLabel">${MODELS[0].label}</span>
                  ${CHEVRON_SVG}
                </button>
                <button type="submit" class="btn btn-accent" id="aiSendBtn" style="width:32px;height:32px;padding:0;border-radius:50%;justify-content:center;box-shadow:0 4px 14px color-mix(in srgb,var(--accent) 40%,transparent);" title="Send">${SEND_SVG}</button>
              </div>
            </div>
          </form>
          <div style="text-align:center;font-size:11px;color:var(--text-muted);opacity:0.8;margin-top:6px;">Astra AI can make mistakes, so double-check important answers.</div>
        </div>
      </section>
    </div>
  `;

  const sidebar = container.querySelector('#aiSidebar');
  const threadListEl = container.querySelector('#aiThreadList');
  const searchInput = container.querySelector('#aiSearchInput');
  const chatTitleEl = container.querySelector('#aiChatTitle');
  const msgsEl = container.querySelector('#aiMessages');
  const form = container.querySelector('#aiForm');
  const input = container.querySelector('#aiPromptInput');
  const sendBtn = container.querySelector('#aiSendBtn');
  const fileInput = container.querySelector('#aiFileInput');
  const attachPreview = container.querySelector('#aiAttachPreview');
  const attachImg = container.querySelector('#aiAttachImg');
  const modelBtn = container.querySelector('#aiModelBtn');
  const modelBtnLogo = container.querySelector('#aiModelBtnLogo');
  const modelBtnLabel = container.querySelector('#aiModelBtnLabel');
  const modelMenu = container.querySelector('#aiModelMenu');
  const modeBtn = container.querySelector('#aiModeBtn');
  const modeBtnLabel = container.querySelector('#aiModeBtnLabel');
  const modeMenu = container.querySelector('#aiModeMenu');
  const personaBtn = container.querySelector('#aiPersonaBtn');
  const personaBtnIcon = container.querySelector('#aiPersonaBtnIcon');
  const personaBtnLabel = container.querySelector('#aiPersonaBtnLabel');
  const personaMenu = container.querySelector('#aiPersonaMenu');
  let personaMenuOpen = false;
  let modeMenuOpen = false;

  const closeAllMenus = () => {
    menuOpen = false;
    personaMenuOpen = false;
    modeMenuOpen = false;
    if (modelMenu) modelMenu.style.display = 'none';
    if (personaMenu) personaMenu.style.display = 'none';
    if (modeMenu) modeMenu.style.display = 'none';
  };

  let cursorBadge = document.getElementById('aiCursorBadge');
  if (!cursorBadge) {
    cursorBadge = document.createElement('div');
    cursorBadge.id = 'aiCursorBadge';
    cursorBadge.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:9999;display:none;filter:drop-shadow(0 3px 8px rgba(0,0,0,0.65));';
    document.body.appendChild(cursorBadge);
  }
  const getPersonaMeta = (id) => PERSONAS.find((x) => x.id === id) || PERSONAS[0];
  const syncPersonaUi = () => {
    const p = getPersonaMeta(selectedPersona);
    if (p.cursorHtml) {
      cursorBadge.innerHTML = p.cursorHtml;
      cursorBadge.style.display = 'block';
    } else {
      cursorBadge.style.display = 'none';
    }
    const brandIcon = container.querySelector('#aiSidebarBrandIcon');
    const brandLbl = container.querySelector('#aiSidebarBrandLabel');
    const hdrBadgeIcon = container.querySelector('#aiHeaderPersonaIcon');
    const hdrBadgeName = container.querySelector('#aiHeaderPersonaName');
    if (brandIcon) brandIcon.innerHTML = p.icon || STAR_SVG;
    if (brandLbl) brandLbl.textContent = p.label;
    if (hdrBadgeIcon) hdrBadgeIcon.innerHTML = p.icon || STAR_SVG;
    if (hdrBadgeName) hdrBadgeName.textContent = p.label;
    if (personaBtnIcon) personaBtnIcon.innerHTML = p.icon || STAR_SVG;
    if (personaBtnLabel) personaBtnLabel.textContent = p.label;
    if (input) input.placeholder = `Message ${p.label} (Shift+Enter for new line)`;
    if (personaMenu) {
      personaMenu.innerHTML = `
        <div class="ai-persona-search-wrap">
          <input type="text" id="aiPersonaSearch" class="field-input" placeholder="Search ${PERSONAS.length} characters..." autocomplete="off" style="height:30px;font-size:12px;border-radius:8px;background:rgba(255,255,255,0.06);" />
        </div>
        <div id="aiPersonaList" class="ai-persona-list ai-scroll">
          ${PERSONAS.map((item) => {
            const act = item.id === selectedPersona;
            return `<button type="button" data-pick-persona="${ctx.escapeHtml(item.id)}" data-search="${ctx.escapeHtml((item.label + ' ' + item.desc + ' ' + item.id).toLowerCase())}" class="astra-dd-item${act ? ' active' : ''}">
              <span style="display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:50%;background:rgba(255,255,255,0.06);flex-shrink:0;overflow:hidden;">${item.icon}</span>
              <span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:1px;">
                <span style="font-size:12.5px;font-weight:700;display:flex;align-items:center;justify-content:space-between;"><span>${ctx.escapeHtml(item.label)}</span>${act ? CHECK_SVG : ''}</span>
                <span style="font-size:11px;color:#9ca3af;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(item.desc)}</span>
              </span>
            </button>`;
          }).join('')}
        </div>`;
      const pSearch = personaMenu.querySelector('#aiPersonaSearch');
      pSearch?.addEventListener('click', (e) => e.stopPropagation());
      pSearch?.addEventListener('input', () => {
        const q = pSearch.value.trim().toLowerCase();
        personaMenu.querySelectorAll('[data-pick-persona]').forEach((b) => {
          b.style.display = (!q || (b.dataset.search || '').includes(q)) ? 'flex' : 'none';
        });
      });
      personaMenu.querySelectorAll('[data-pick-persona]').forEach((b) => {
        b.onclick = () => {
          selectedPersona = b.dataset.pickPersona || 'astra';
          try { localStorage.setItem(AI_PERSONA_STORAGE, selectedPersona); } catch {}
          closeAllMenus();
          syncPersonaUi();
          renderMessages();
        };
      });
    }
  };
  const onPointerMove = (e) => {
    if (cursorBadge.style.display === 'none') return;
    cursorBadge.style.transform = `translate3d(${e.clientX + 14}px, ${e.clientY + 14}px, 0)`;
  };
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  syncPersonaUi();
  const usageText = container.querySelector('#aiUsageText');
  const usageBar = container.querySelector('#aiUsageBar');
  const upgradeBtn = container.querySelector('#aiUpgradeBtn');
  const screenBar = container.querySelector('#aiScreenBar');
  const screenVideo = container.querySelector('#aiScreenVideo');
  const screenPopout = container.querySelector('#aiScreenPopout');
  const popoutVideo = container.querySelector('#aiPopoutVideo');
  const shareBtn = container.querySelector('#aiShareScreenBtn');

  function getModelMeta(id) {
    return MODELS.find((m) => m.id === id) || MODELS[0];
  }

  function syncModelUi() {
    const cur = getModelMeta(selectedModel);
    if (modelBtnLogo) modelBtnLogo.innerHTML = cur.logo;
    if (modelBtnLabel) modelBtnLabel.textContent = cur.label;
    if (modelMenu) {
      modelMenu.innerHTML = MODELS.map((m) => {
        const act = m.id === selectedModel;
        return `<button type="button" data-pick-model="${ctx.escapeHtml(m.id)}" style="width:100%;text-align:left;padding:8px 10px;border-radius:10px;border:none;background:${act ? 'rgba(255,255,255,0.1)' : 'transparent'};color:#f4f4f6;cursor:pointer;display:flex;align-items:center;gap:9px;">
          <span style="display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:7px;background:rgba(255,255,255,0.06);flex-shrink:0;">${m.logo}</span>
          <span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:1px;">
            <span style="font-size:12.5px;font-weight:700;display:flex;align-items:center;justify-content:space-between;"><span>${ctx.escapeHtml(m.label)}</span>${act ? CHECK_SVG : ''}</span>
            <span style="font-size:11px;color:#9ca3af;">${ctx.escapeHtml(m.desc)}</span>
          </span>
        </button>`;
      }).join('');
      modelMenu.querySelectorAll('[data-pick-model]').forEach((b) => {
        b.onclick = () => {
          selectedModel = b.dataset.pickModel;
          try { localStorage.setItem(AI_MODEL_STORAGE, selectedModel); } catch {}
          menuOpen = false;
          modelMenu.style.display = 'none';
          syncModelUi();
        };
      });
    }
  }
  syncModelUi();

  function syncModeUi() {
    const curMode = MODES.find((m) => m.id === selectedMode) || MODES[0];
    if (modeBtnLabel) modeBtnLabel.textContent = curMode.label;
    if (modeMenu) {
      modeMenu.innerHTML = MODES.map((m) => {
        const act = m.id === selectedMode;
        return `<button type="button" data-pick-mode="${ctx.escapeHtml(m.id)}" class="astra-dd-item${act ? ' active' : ''}">
          <span style="flex:1;font-size:12.5px;font-weight:700;display:flex;align-items:center;justify-content:space-between;"><span>${ctx.escapeHtml(m.label)}</span>${act ? CHECK_SVG : ''}</span>
        </button>`;
      }).join('');
      modeMenu.querySelectorAll('[data-pick-mode]').forEach((b) => {
        b.onclick = () => {
          selectedMode = b.dataset.pickMode || 'balanced';
          try { localStorage.setItem(AI_MODE_STORAGE, selectedMode); } catch {}
          closeAllMenus();
          syncModeUi();
        };
      });
    }
  }
  syncModeUi();

  const togglePersonaMenu = (e) => {
    e?.stopPropagation?.();
    const next = !personaMenuOpen;
    closeAllMenus();
    personaMenuOpen = next;
    if (personaMenu) {
      personaMenu.style.display = personaMenuOpen ? 'flex' : 'none';
      if (personaMenuOpen) setTimeout(() => personaMenu.querySelector('#aiPersonaSearch')?.focus(), 20);
    }
  };
  personaBtn?.addEventListener('click', togglePersonaMenu);
  container.querySelector('#aiHeaderPersonaBadge')?.addEventListener('click', togglePersonaMenu);
  modeBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const next = !modeMenuOpen;
    closeAllMenus();
    modeMenuOpen = next;
    if (modeMenu) modeMenu.style.display = modeMenuOpen ? 'flex' : 'none';
  });
  modelBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const next = !menuOpen;
    closeAllMenus();
    menuOpen = next;
    if (modelMenu) modelMenu.style.display = menuOpen ? 'flex' : 'none';
  });
  const closeMenuOnDoc = (e) => {
    if (
      (menuOpen && !modelMenu?.contains(e.target) && !modelBtn?.contains(e.target)) ||
      (personaMenuOpen && !personaMenu?.contains(e.target) && !personaBtn?.contains(e.target)) ||
      (modeMenuOpen && !modeMenu?.contains(e.target) && !modeBtn?.contains(e.target))
    ) {
      closeAllMenus();
    }
  };
  document.addEventListener('click', closeMenuOnDoc);

  function activeThread() {
    return threads.find((t) => t.id === activeThreadId) || null;
  }

  function formatAiText(raw) {
    let codeBlocks = [];
    let html = ctx.escapeHtml(String(raw || ''));
    html = html.replace(/```([a-z0-9_-]*)\n([\s\S]*?)```/gi, (_, lang, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push({ lang: lang || 'code', code });
      return `__ASTRA_CODE_${idx}__`;
    });
    html = html.replace(/`([^`]+)`/g, '<code style="font-family:var(--font-mono);font-size:12.5px;padding:1px 6px;border-radius:6px;background:var(--bg-3-base);">$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    html = html.replace(/__ASTRA_CODE_(\d+)__/g, (_, i) => {
      const blk = codeBlocks[Number(i)];
      if (!blk) return '';
      return `<div style="margin:10px 0;border-radius:12px;background:#0a0a0f;border:1px solid var(--border-3);overflow:hidden;">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 12px;border-bottom:1px solid var(--border-4);background:rgba(255,255,255,0.03);font-size:11px;color:var(--text-muted);">
          <span>${ctx.escapeHtml(blk.lang)}</span>
          <button type="button" class="btn" data-copy-code style="height:22px;padding:0 8px;font-size:11px;gap:4px;">${COPY_SVG}<span>Copy</span></button>
        </div>
        <pre style="margin:0;padding:12px 14px;overflow-x:auto;font-family:var(--font-mono);font-size:12.5px;line-height:1.5;"><code>${blk.code}</code></pre>
      </div>`;
    });
    return html;
  }

  async function saveThreadsToServer() {
    try {
      await fetch('/api/user/state', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aiThreads: threads.slice(0, 25) })
      });
    } catch {}
  }

  function renderThreadList() {
    const q = searchQuery.trim().toLowerCase();
    const visible = q ? threads.filter((t) => (t.title || '').toLowerCase().includes(q)) : threads;
    if (!visible.length) {
      threadListEl.innerHTML = `<div style="font-size:12px;color:var(--text-muted);padding:8px;">${q ? 'No matching chats' : 'No saved chats yet'}</div>`;
      return;
    }
    threadListEl.innerHTML = visible.map((t) => {
      const act = t.id === activeThreadId;
      return `<div data-tid="${ctx.escapeHtml(t.id)}" class="ai-thread-row${act ? ' active' : ''}"><span style="font-size:12.5px;font-weight:${act ? '700' : '500'};color:${act ? 'var(--bright-text)' : 'var(--text)'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;">${ctx.escapeHtml(t.title || 'New chat')}</span><button type="button" class="tb-icon-btn ai-thread-del" data-del-tid="${ctx.escapeHtml(t.id)}" title="Delete">${CLOSE_SVG}</button></div>`;
    }).join('');
    threadListEl.querySelectorAll('[data-tid]').forEach((row) => {
      row.onclick = (e) => {
        const del = e.target.closest('[data-del-tid]');
        if (del) {
          e.stopPropagation();
          const delId = del.dataset.delTid;
          threads = threads.filter((x) => x.id !== delId);
          if (activeThreadId === delId) activeThreadId = threads[0]?.id || '';
          renderThreadList();
          renderMessages();
          saveThreadsToServer();
          return;
        }
        activeThreadId = row.dataset.tid;
        renderThreadList();
        renderMessages();
      };
    });
  }

  function renderMessages() {
    const cur = activeThread();
    const msgs = cur ? cur.messages : [];
    if (chatTitleEl) chatTitleEl.textContent = cur ? (cur.title || 'New Chat') : '';

    if (!msgs.length) {
      const pMeta = getPersonaMeta(selectedPersona);
      const featuredIds = ['astra', 'gojo', 'sukuna', 'teto', 'miku', 'tsundere', 'spiderman', 'batman', 'gordon'];
      const featuredHtml = featuredIds.map((fid) => {
        const fp = getPersonaMeta(fid);
        const active = fp.id === selectedPersona;
        return `<button type="button" class="ai-qchar-chip${active ? ' active' : ''}" data-hero-char="${ctx.escapeHtml(fp.id)}">${fp.icon}<span>${ctx.escapeHtml(fp.label.split(' ')[0])}</span></button>`;
      }).join('');
      msgsEl.innerHTML = `<div class="ai-hero-wrap">
        <div class="ai-hero-avatar" id="aiHeroAvatarBtn" title="Switch character">${pMeta.icon || STAR_SVG}</div>
        <div style="display:inline-flex;align-items:center;gap:6px;padding:3px 11px;border-radius:999px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.09);font-size:11.5px;font-weight:700;color:var(--text-muted);">${ctx.escapeHtml(greeting)}</div>
        <h2 class="ai-hero-title">${ctx.escapeHtml(pMeta.hero)}</h2>
        <div style="font-size:13.5px;color:var(--text-muted);max-width:460px;">${selectedPersona === 'verity' ? 'Ask me anything, I know everything.' : ctx.escapeHtml(pMeta.desc)}</div>
        <div class="ai-quick-chars">${featuredHtml}<button type="button" class="ai-qchar-chip" id="aiHeroBrowseChars"><span>+${PERSONAS.length - featuredIds.length} More</span></button></div>
        <div class="ai-suggest-grid">${SUGGESTIONS.map((s) => `<button type="button" data-suggest="${ctx.escapeHtml(s.prompt)}" class="ai-suggest-card"><span style="font-size:13px;font-weight:700;color:var(--bright-text);display:flex;align-items:center;justify-content:space-between;"><span>${ctx.escapeHtml(s.title)}</span><span style="opacity:0.45;">&#8599;</span></span><span style="font-size:11.5px;color:var(--text-muted);line-height:1.4;">${ctx.escapeHtml(s.sub)}</span></button>`).join('')}</div>
      </div>`;
      msgsEl.querySelectorAll('[data-suggest]').forEach((b) => {
        b.onclick = () => { if (input) { input.value = b.dataset.suggest; input.focus(); } };
      });
      msgsEl.querySelectorAll('[data-hero-char]').forEach((b) => {
        b.onclick = () => {
          selectedPersona = b.dataset.heroChar || 'astra';
          try { localStorage.setItem(AI_PERSONA_STORAGE, selectedPersona); } catch {}
          syncPersonaUi();
          renderMessages();
        };
      });
      msgsEl.querySelector('#aiHeroAvatarBtn')?.addEventListener('click', togglePersonaMenu);
      msgsEl.querySelector('#aiHeroBrowseChars')?.addEventListener('click', togglePersonaMenu);
      return;
    }

    msgsEl.innerHTML = msgs.map((m, idx) => {
      if (m.role === 'user') {
        return `<div class="ai-user-bubble">${ctx.escapeHtml(m.text)}</div>`;
      }
      const meta = getModelMeta(m.model || selectedModel);
      const pMeta = getPersonaMeta(m.persona || selectedPersona);
      const msgAvatar = pMeta.id !== 'astra' ? pMeta.icon : meta.logo;
      const msgAuthor = pMeta.id !== 'astra' ? pMeta.label : meta.label;
      const msgModelSub = pMeta.id !== 'astra' ? meta.label : '';
      const isLast = idx === msgs.length - 1;
      const thoughtSec = m.elapsedMs ? `${(m.elapsedMs / 1000).toFixed(1)}s` : '';
      const reasoningTxt = Array.isArray(m.reasoning_details)
        ? m.reasoning_details.map((r) => r?.text || r?.summary || '').filter(Boolean).join('\n')
        : (typeof m.reasoning_details === 'string' ? m.reasoning_details : '');
      return `<div class="ai-bot-row">
        <div class="ai-bot-avatar${pMeta.id !== 'astra' ? ' is-char' : ''}" title="${ctx.escapeHtml(msgAuthor)}">${msgAvatar}</div>
        <div style="flex:1;min-width:0;">
          <div style="display:flex;align-items:center;gap:7px;margin-bottom:4px;flex-wrap:wrap;">
            <span style="font-size:13.5px;font-weight:700;color:var(--bright-text);letter-spacing:-0.01em;">${ctx.escapeHtml(msgAuthor)}</span>
            ${msgModelSub ? `<span style="font-size:11.5px;font-weight:500;color:var(--text-muted);">${ctx.escapeHtml(msgModelSub)}</span>` : ''}
            ${thoughtSec ? `<span style="padding:1px 7px;border-radius:999px;background:rgba(255,255,255,0.055);font-family:var(--font-mono);font-size:10.5px;color:var(--text-muted);">${thoughtSec}</span>` : ''}
          </div>
          ${reasoningTxt ? `<details style="margin-bottom:8px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,0.03);border:1px solid var(--border-4);font-size:12px;color:var(--text-muted);"><summary style="cursor:pointer;font-weight:600;color:var(--text);">Thinking process</summary><div style="margin-top:6px;white-space:pre-wrap;line-height:1.45;">${ctx.escapeHtml(reasoningTxt)}</div></details>` : ''}
          <div class="astra-ai-answer" style="white-space:pre-wrap;">${formatAiText(m.text)}</div>
          ${m.deck && Array.isArray(m.deck.slides) ? (() => {
            const dTheme = PPT_THEMES[m.deckTheme || 'dark'] || PPT_THEMES.dark;
            const allS = [{ title: m.deck.title || 'Presentation', subtitle: m.deck.subtitle || '', isCover: true, notes: '' }, ...m.deck.slides];
            const sIdx = Math.max(0, Math.min(allS.length - 1, Number(m.deckIdx || 0)));
            const sl = allS[sIdx];
            return `
              <div style="margin-top:10px;display:flex;flex-direction:column;gap:8px;max-width:620px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <div style="display:flex;align-items:center;gap:6px;">
                    <button type="button" class="btn" data-msg-ppt-prev="${idx}" style="height:26px;padding:0 10px;font-size:11.5px;" ${sIdx === 0 ? 'disabled' : ''}>&larr; Prev</button>
                    <span style="font-size:11.5px;font-weight:700;color:var(--text-muted);">Slide ${sIdx + 1} / ${allS.length}</span>
                    <button type="button" class="btn" data-msg-ppt-next="${idx}" style="height:26px;padding:0 10px;font-size:11.5px;" ${sIdx >= allS.length - 1 ? 'disabled' : ''}>Next &rarr;</button>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;">
                    <select class="btn" data-msg-ppt-theme="${idx}" style="height:26px;padding:0 8px;font-size:11.5px;">
                      <option value="dark" ${(m.deckTheme || 'dark') === 'dark' ? 'selected' : ''}>Dark</option>
                      <option value="blue" ${m.deckTheme === 'blue' ? 'selected' : ''}>Cobalt</option>
                      <option value="light" ${m.deckTheme === 'light' ? 'selected' : ''}>Light</option>
                      <option value="christmas" ${m.deckTheme === 'christmas' ? 'selected' : ''}>Christmas</option>
                    </select>
                    <button type="button" class="btn btn-accent" data-msg-ppt-dl="${idx}" style="height:26px;padding:0 12px;font-size:11.5px;font-weight:700;">Download .pptx</button>
                  </div>
                </div>
                <div style="aspect-ratio:16/9;width:100%;border-radius:14px;background:${dTheme.bg};color:${dTheme.fg};border:1px solid var(--border-3);padding:22px 26px;display:flex;flex-direction:column;justify-content:space-between;gap:10px;box-shadow:0 14px 34px rgba(0,0,0,0.45);overflow:hidden;position:relative;">
                  ${renderSlideBodyHtml(sl, sIdx, allS.length, dTheme)}
                </div>
                ${sl.notes ? `<div style="padding:8px 12px;border-radius:10px;background:rgba(255,255,255,0.04);border:1px solid var(--border-4);font-size:11.5px;color:var(--text-muted);"><strong>Notes:</strong> ${ctx.escapeHtml(sl.notes)}</div>` : ''}
              </div>
            `;
          })() : ''}
          <div class="ai-msg-actions">
            <button type="button" class="ai-msg-act" data-copy-msg="${idx}" title="Copy response">${COPY_SVG}<span>Copy</span></button>
            ${isLast && !busy ? `<button type="button" class="ai-msg-act" data-regen-last title="Regenerate response">${REGEN_SVG}<span>Regenerate</span></button>` : ''}
          </div>
        </div>
      </div>`;
    }).join('') + (busy ? `<div id="aiThinkingRow" style="align-self:flex-start;display:flex;align-items:center;gap:10px;padding:6px 4px;color:var(--text-muted);font-size:13.5px;"><span class="astra-star-spin">${STAR_SVG}</span><span id="aiThinkStage">${ctx.escapeHtml(thinkStageText)}</span><span id="aiThinkTimer" style="font-family:var(--font-mono);font-size:11.5px;padding:2px 7px;border-radius:999px;background:rgba(255,255,255,0.06);border:1px solid var(--border-4);color:var(--bright-text);">0.0s</span></div>` : '');

    msgsEl.querySelectorAll('[data-copy-msg]').forEach((b) => {
      b.onclick = async () => {
        const msg = msgs[Number(b.dataset.copyMsg)];
        if (!msg) return;
        try {
          await navigator.clipboard.writeText(msg.text || '');
          ctx.showToast('Copied response');
        } catch {}
      };
    });
    msgsEl.querySelectorAll('[data-copy-code]').forEach((b) => {
      b.onclick = async () => {
        const codeEl = b.closest('div')?.nextElementSibling?.querySelector('code');
        if (!codeEl) return;
        try {
          await navigator.clipboard.writeText(codeEl.textContent || '');
          ctx.showToast('Copied code');
        } catch {}
      };
    });
    msgsEl.querySelector('[data-regen-last]')?.addEventListener('click', () => {
      regenerateLast();
    });
    msgsEl.querySelectorAll('[data-msg-ppt-prev]').forEach((b) => {
      b.onclick = () => { const m = msgs[Number(b.dataset.msgPptPrev)]; if (m) { m.deckIdx = Math.max(0, (m.deckIdx || 0) - 1); renderMessages(); } };
    });
    msgsEl.querySelectorAll('[data-msg-ppt-next]').forEach((b) => {
      b.onclick = () => { const m = msgs[Number(b.dataset.msgPptNext)]; if (m?.deck) { m.deckIdx = Math.min(m.deck.slides.length, (m.deckIdx || 0) + 1); renderMessages(); } };
    });
    msgsEl.querySelectorAll('[data-msg-ppt-theme]').forEach((s) => {
      s.onchange = () => { const m = msgs[Number(s.dataset.msgPptTheme)]; if (m) { m.deckTheme = s.value; renderMessages(); } };
    });
    msgsEl.querySelectorAll('[data-msg-ppt-dl]').forEach((b) => {
      b.onclick = () => { const m = msgs[Number(b.dataset.msgPptDl)]; if (m?.deck) exportDeckToPptx(m.deck, m.deckTheme || 'dark'); };
    });

    msgsEl.scrollTop = msgsEl.scrollHeight;
    const popoutChat = container.querySelector('#aiPopoutChat');
    if (popoutChat) {
      if (!msgs.length) {
        popoutChat.innerHTML = `<div style="color:var(--text-muted);">Screen sharing in background. Ask anything here — only chat is visible.</div>`;
      } else {
        popoutChat.innerHTML = msgs.slice(-12).map((m) => {
          const isUser = m.role === 'user';
          return `<div style="align-self:${isUser ? 'flex-end' : 'flex-start'};max-width:90%;padding:8px 11px;border-radius:14px;background:${isUser ? '#1d2433' : 'rgba(255,255,255,0.06)'};border:1px solid ${isUser ? 'rgba(56,189,248,0.22)' : 'rgba(255,255,255,0.08)'};color:var(--bright-text);white-space:pre-wrap;word-break:break-word;">${isUser ? ctx.escapeHtml(m.text) : formatAiText(m.text)}</div>`;
        }).join('') + (busy ? `<div style="color:var(--text-muted);font-style:italic;">Thinking...</div>` : '');
        popoutChat.scrollTop = popoutChat.scrollHeight;
      }
    }
  }

  function updateUsageUi(u) {
    if (u) {
      const remainEl = container.querySelector('#aiUsageRemain');
      if (u.unlimited) {
        if (usageText) usageText.textContent = 'Unlimited';
        if (usageBar) usageBar.style.width = '100%';
        if (remainEl) remainEl.textContent = 'Unlimited';
        if (upgradeBtn) upgradeBtn.style.display = 'none';
      } else {
        const limit = Math.max(1, u.limit || 200);
        const used = u.used || 0;
        const left = Math.max(0, limit - used);
        const pct = Math.min(100, Math.round((used / limit) * 100));
        if (usageText) usageText.textContent = `${used} / ${limit}`;
        if (usageBar) usageBar.style.width = `${pct}%`;
        if (remainEl) remainEl.textContent = `${left} left`;
        if (upgradeBtn) upgradeBtn.style.display = 'inline-flex';
      }
    }
    const modelEl = container.querySelector('#aiUsageModel');
    if (modelEl) modelEl.textContent = getModelMeta(selectedModel).label;
    const chatsEl = container.querySelector('#aiUsageChats');
    if (chatsEl) chatsEl.textContent = String(threads.length || 0);
  }

  // --- Writing Tools (Detector + Rewrite using flagship Nemotron 3 Ultra 550B) ---
  const writingBtn = container.querySelector('#aiWritingBtn');
  const writingPane = container.querySelector('#aiWritingPane');
  const composerWrap = form?.parentElement;
  const wtSubtitle = container.querySelector('#wtSubtitle');
  const wtTabDetector = container.querySelector('#wtTabDetector');
  const wtTabRewrite = container.querySelector('#wtTabRewrite');
  const wtInput = container.querySelector('#wtInput');
  const wtWordCount = container.querySelector('#wtWordCount');
  const wtWordBar = container.querySelector('#wtWordBar');
  const wtStyleSelect = container.querySelector('#wtStyleSelect');
  const wtPasteBtn = container.querySelector('#wtPasteBtn');
  const wtClearBtn = container.querySelector('#wtClearBtn');
  const wtRunBtn = container.querySelector('#wtRunBtn');
  const wtResultBox = container.querySelector('#wtResultBox');
  let writingOpen = false;
  let wtMode = 'detector';
  let wtBusy = false;

  const syncWtMode = () => {
    const isDet = wtMode === 'detector';
    if (wtTabDetector) {
      wtTabDetector.style.color = isDet ? '#38bdf8' : 'var(--text-muted)';
      wtTabDetector.style.borderBottomColor = isDet ? '#38bdf8' : 'transparent';
    }
    if (wtTabRewrite) {
      wtTabRewrite.style.color = !isDet ? '#38bdf8' : 'var(--text-muted)';
      wtTabRewrite.style.borderBottomColor = !isDet ? '#38bdf8' : 'transparent';
    }
    if (wtSubtitle) {
      wtSubtitle.textContent = isDet
        ? 'Check how likely a piece of writing is to be AI generated.'
        : 'Rewrite and humanize your writing using our best writing model.';
    }
    if (wtInput) {
      wtInput.placeholder = isDet
        ? 'Paste an essay or a few paragraphs to check'
        : 'Paste text to rewrite, polish, or humanize';
    }
    if (wtStyleSelect) wtStyleSelect.style.display = isDet ? 'none' : 'inline-block';
    if (wtRunBtn) wtRunBtn.textContent = isDet ? 'Check AI' : 'Rewrite';
  };

  const updateWtWords = () => {
    const txt = (wtInput?.value || '').trim();
    const words = txt ? txt.split(/\s+/).filter(Boolean).length : 0;
    if (wtWordCount) wtWordCount.textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
    if (wtWordBar) wtWordBar.style.width = `${Math.min(100, Math.round((words / 250) * 100))}%`;
  };

  writingBtn?.addEventListener('click', () => {
    writingOpen = !writingOpen;
    slidesOpen = false;
    if (slidesPane) slidesPane.style.display = 'none';
    slidesBtn?.classList.remove('btn-accent');
    if (writingPane) writingPane.style.display = writingOpen ? 'flex' : 'none';
    if (msgsEl) msgsEl.style.display = writingOpen ? 'none' : 'flex';
    if (composerWrap) composerWrap.style.display = writingOpen ? 'none' : 'block';
    writingBtn.classList.toggle('btn-accent', writingOpen);
    if (chatTitleEl) chatTitleEl.textContent = writingOpen ? 'Writing Tools' : (activeThread()?.title || 'New Chat');
  });

  // --- PowerPoint (.pptx) Generator ---
  const slidesBtn = container.querySelector('#aiSlidesBtn');
  const slidesPane = container.querySelector('#aiSlidesPane');
  const pptTopicInput = container.querySelector('#pptTopicInput');
  const pptCountSelect = container.querySelector('#pptCountSelect');
  const pptThemeSelect = container.querySelector('#pptThemeSelect');
  const pptGenBtn = container.querySelector('#pptGenBtn');
  const pptPreviewWrap = container.querySelector('#pptPreviewWrap');
  let slidesOpen = false;
  let pptBusy = false;
  let currentDeck = null;
  let currentSlideIdx = 0;

  const PPT_THEMES = {
    dark: { bg: '#0f111a', fg: '#f8fafc', accent: '#38bdf8', sub: '#94a3b8' },
    blue: { bg: '#0b192c', fg: '#f1f5f9', accent: '#60a5fa', sub: '#cbd5e1' },
    light: { bg: '#f8fafc', fg: '#0f172a', accent: '#2563eb', sub: '#475569' },
    christmas: { bg: '#140c0e', fg: '#fef2f2', accent: '#ef4444', sub: '#bbf7d0' }
  };

  function renderSlideBodyHtml(s, sIdx, total, th) {
    const coverImg = s.isCover ? (s.coverImage || '') : '';
    const imgUrl = coverImg || s.imageUrl || '';
    const hasImg = !!imgUrl;
    const footer = `<div style="display:flex;align-items:center;justify-content:space-between;font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:${th.sub};opacity:.7;margin-top:auto;padding-top:6px;"><span>${ctx.escapeHtml(s.isCover ? 'PRESENTATION' : (s.kicker || 'ASTRA DECK'))}</span><span>${String(sIdx + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}</span></div>`;

    if (s.isCover) {
      return `
        <div style="display:flex;align-items:center;gap:20px;flex:1;min-height:0;">
          <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:10px;${hasImg ? 'text-align:left;' : 'text-align:center;align-items:center;'}">
            <div style="width:44px;height:4px;border-radius:999px;background:${th.accent};"></div>
            <h3 style="margin:0;font-size:24px;font-weight:900;line-height:1.15;">${ctx.escapeHtml(s.title || '')}</h3>
            ${s.subtitle ? `<div style="font-size:13.5px;color:${th.sub};line-height:1.4;">${ctx.escapeHtml(s.subtitle)}</div>` : ''}
          </div>
          ${hasImg ? `<img src="${ctx.escapeHtml(imgUrl)}" alt="" style="width:42%;height:88%;object-fit:cover;border-radius:12px;border:1px solid rgba(255,255,255,0.12);flex-shrink:0;" />` : ''}
        </div>
        ${footer}
      `;
    }

    const head = `
      <div style="display:flex;flex-direction:column;gap:4px;">
        <div style="font-size:10px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:${th.accent};">${ctx.escapeHtml(s.kicker || '')}</div>
        <h3 style="margin:0;font-size:18.5px;font-weight:900;line-height:1.2;">${ctx.escapeHtml(s.title || '')}</h3>
      </div>
    `;

    const lay = s.layout || (hasImg ? 'image_right' : 'bullets');
    if (lay === 'stats' && Array.isArray(s.stats) && s.stats.length) {
      return `
        ${head}
        <div style="display:grid;grid-template-columns:repeat(${Math.min(3, s.stats.length)},minmax(0,1fr));gap:10px;margin:4px 0;">
          ${s.stats.map((st) => `<div style="padding:12px;border-radius:10px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1);"><div style="font-size:20px;font-weight:900;color:${th.accent};">${ctx.escapeHtml(st.value)}</div><div style="font-size:11.5px;color:${th.sub};margin-top:3px;">${ctx.escapeHtml(st.label)}</div></div>`).join('')}
        </div>
        ${Array.isArray(s.bullets) && s.bullets.length ? `<ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:5px;font-size:12.5px;color:${th.sub};">${s.bullets.slice(0, 3).map((b) => `<li>${ctx.escapeHtml(b)}</li>`).join('')}</ul>` : ''}
        ${footer}
      `;
    }

    if (lay === 'two_col' && s.left && s.right) {
      return `
        ${head}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;flex:1;min-height:0;align-items:stretch;">
          ${[s.left, s.right].map((col) => `<div style="padding:12px;border-radius:10px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);display:flex;flex-direction:column;gap:6px;"><strong style="font-size:13px;color:${th.accent};">${ctx.escapeHtml(col.heading || '')}</strong><ul style="margin:0;padding-left:16px;display:flex;flex-direction:column;gap:4px;font-size:12px;color:${th.sub};">${(col.points || []).map((pt) => `<li>${ctx.escapeHtml(pt)}</li>`).join('')}</ul></div>`).join('')}
        </div>
        ${footer}
      `;
    }

    if (lay === 'quote' && s.quote?.text) {
      return `
        ${head}
        <div style="margin:auto 0;padding:16px 18px;border-left:4px solid ${th.accent};background:rgba(255,255,255,0.04);border-radius:0 10px 10px 0;">
          <div style="font-size:15.5px;font-weight:700;font-style:italic;line-height:1.45;">&ldquo;${ctx.escapeHtml(s.quote.text)}&rdquo;</div>
          ${s.quote.author ? `<div style="font-size:12px;color:${th.accent};margin-top:8px;font-weight:700;">&mdash; ${ctx.escapeHtml(s.quote.author)}</div>` : ''}
        </div>
        ${footer}
      `;
    }

    if (lay === 'timeline' && Array.isArray(s.bullets) && s.bullets.length) {
      return `
        ${head}
        <div style="display:flex;flex-direction:column;gap:8px;margin:4px 0;">
          ${s.bullets.slice(0, 4).map((b, bi) => `<div style="display:flex;align-items:flex-start;gap:10px;"><span style="min-width:24px;height:24px;border-radius:999px;background:${th.accent};color:#09090b;font-size:11px;font-weight:900;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">0${bi + 1}</span><span style="font-size:12.5px;color:${th.sub};line-height:1.4;padding-top:2px;">${ctx.escapeHtml(b)}</span></div>`).join('')}
        </div>
        ${footer}
      `;
    }

    if (hasImg) {
      const imgFirst = lay === 'image_left';
      const imgEl = `<img src="${ctx.escapeHtml(imgUrl)}" alt="" style="width:40%;height:100%;max-height:210px;object-fit:cover;border-radius:10px;border:1px solid rgba(255,255,255,0.12);flex-shrink:0;" />`;
      const txtEl = `<ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:7px;font-size:12.5px;line-height:1.42;color:${th.sub};flex:1;min-width:0;">${(s.bullets || []).map((b) => `<li>${ctx.escapeHtml(b)}</li>`).join('')}</ul>`;
      return `
        ${head}
        <div style="display:flex;align-items:center;gap:16px;flex:1;min-height:0;">
          ${imgFirst ? imgEl + txtEl : txtEl + imgEl}
        </div>
        ${footer}
      `;
    }

    return `
      ${head}
      <ul style="margin:4px 0 0;padding-left:20px;display:flex;flex-direction:column;gap:8px;font-size:13.5px;line-height:1.45;color:${th.sub};">${(s.bullets || []).map((b) => `<li>${ctx.escapeHtml(b)}</li>`).join('')}</ul>
      ${footer}
    `;
  }

  async function fetchImgAsDataUri(url) {
    if (!url) return '';
    try {
      const r = await fetch(url, { credentials: 'same-origin', signal: AbortSignal.timeout(3500) });
      if (!r.ok) return '';
      const blob = await r.blob();
      if (!blob.type.startsWith('image/')) return '';
      return await new Promise((resolve) => {
        const fr = new FileReader();
        fr.onload = () => resolve(typeof fr.result === 'string' ? fr.result : '');
        fr.onerror = () => resolve('');
        fr.readAsDataURL(blob);
      });
    } catch {
      return '';
    }
  }

  async function exportDeckToPptx(deck, themeKey = 'dark') {
    const th = PPT_THEMES[themeKey] || PPT_THEMES.dark;
    try {
      if (!window.PptxGenJS) {
        ctx.showToast('Loading PowerPoint exporter...');
        const loadScript = (src) => new Promise((res, rej) => {
          const sc = document.createElement('script');
          sc.src = src;
          sc.onload = res;
          sc.onerror = rej;
          document.head.appendChild(sc);
        });
        try {
          await loadScript('/vendor/pptxgen/pptxgen.bundle.js');
        } catch {
          await loadScript('https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js');
        }
      }
      ctx.showToast('Embedding images & building .pptx...');
      const [coverData, ...slideImgs] = await Promise.all([
        fetchImgAsDataUri(deck.coverImage || ''),
        ...(deck.slides || []).map((sl) => fetchImgAsDataUri(sl.imageUrl || ''))
      ]);
      const pptx = new window.PptxGenJS();
      pptx.layout = 'LAYOUT_16x9';
      const bgHex = th.bg.replace('#', '');
      const fgHex = th.fg.replace('#', '');
      const accHex = th.accent.replace('#', '');
      const subHex = th.sub.replace('#', '');
      const cardFill = themeKey === 'light' ? 'E2E8F0' : '1B2234';
      const total = 1 + (deck.slides || []).length;

      const cover = pptx.addSlide();
      cover.background = { color: bgHex };
      if (coverData) {
        cover.addShape(pptx.ShapeType.rect, { x: 0.7, y: 1.65, w: 0.9, h: 0.08, fill: { color: accHex } });
        cover.addText(deck.title || 'Presentation', { x: 0.7, y: 1.85, w: 4.9, h: 1.5, fontSize: 30, bold: true, color: fgHex });
        if (deck.subtitle) cover.addText(deck.subtitle, { x: 0.7, y: 3.4, w: 4.9, h: 1.0, fontSize: 15, color: subHex });
        cover.addImage({ data: coverData, x: 5.9, y: 0.7, w: 3.5, h: 4.2, sizing: { type: 'cover', w: 3.5, h: 4.2 } });
      } else {
        cover.addShape(pptx.ShapeType.rect, { x: 4.5, y: 1.9, w: 1.0, h: 0.08, fill: { color: accHex } });
        cover.addText(deck.title || 'Presentation', { x: 0.8, y: 2.2, w: 8.4, h: 1.2, fontSize: 34, bold: true, color: fgHex, align: 'center' });
        if (deck.subtitle) cover.addText(deck.subtitle, { x: 1.2, y: 3.4, w: 7.6, h: 0.8, fontSize: 16, color: subHex, align: 'center' });
      }

      (deck.slides || []).forEach((sl, idx) => {
        const slide = pptx.addSlide();
        slide.background = { color: bgHex };
        const imgData = slideImgs[idx] || '';
        slide.addText(String(sl.kicker || `SLIDE ${idx + 2}`).toUpperCase(), { x: 0.65, y: 0.35, w: 7.0, h: 0.3, fontSize: 10, bold: true, color: accHex });
        slide.addText(sl.title || '', { x: 0.65, y: 0.62, w: 8.7, h: 0.6, fontSize: 23, bold: true, color: fgHex });
        slide.addText(`${String(idx + 2).padStart(2, '0')} / ${String(total).padStart(2, '0')}`, { x: 8.4, y: 5.2, w: 1.0, h: 0.25, fontSize: 9, color: subHex, align: 'right' });

        const lay = sl.layout || (imgData ? 'image_right' : 'bullets');
        if (lay === 'stats' && Array.isArray(sl.stats) && sl.stats.length) {
          const n = Math.min(3, sl.stats.length);
          const cw = (8.7 - (n - 1) * 0.25) / n;
          sl.stats.slice(0, 3).forEach((st, si) => {
            const cx = 0.65 + si * (cw + 0.25);
            slide.addShape(pptx.ShapeType.roundRect, { x: cx, y: 1.45, w: cw, h: 1.35, fill: { color: cardFill }, rectRadius: 0.12 });
            slide.addText(String(st.value), { x: cx + 0.15, y: 1.58, w: cw - 0.3, h: 0.55, fontSize: 24, bold: true, color: accHex });
            slide.addText(String(st.label), { x: cx + 0.15, y: 2.15, w: cw - 0.3, h: 0.5, fontSize: 12, color: subHex });
          });
          const bullets = (sl.bullets || []).slice(0, 3).map((b) => ({ text: String(b), options: { bullet: true, color: subHex, fontSize: 15, breakLine: true } }));
          if (bullets.length) slide.addText(bullets, { x: 0.65, y: 3.1, w: 8.7, h: 2.0, valign: 'top' });
        } else if (lay === 'two_col' && sl.left && sl.right) {
          [sl.left, sl.right].forEach((col, ci) => {
            const cx = 0.65 + ci * 4.48;
            slide.addShape(pptx.ShapeType.roundRect, { x: cx, y: 1.45, w: 4.22, h: 3.5, fill: { color: cardFill }, rectRadius: 0.12 });
            slide.addText(String(col.heading || ''), { x: cx + 0.2, y: 1.62, w: 3.82, h: 0.4, fontSize: 15, bold: true, color: accHex });
            const pts = (col.points || []).map((pt) => ({ text: String(pt), options: { bullet: true, color: subHex, fontSize: 13.5, breakLine: true } }));
            if (pts.length) slide.addText(pts, { x: cx + 0.2, y: 2.1, w: 3.82, h: 2.7, valign: 'top' });
          });
        } else if (lay === 'quote' && sl.quote?.text) {
          slide.addShape(pptx.ShapeType.rect, { x: 0.65, y: 1.85, w: 0.1, h: 2.1, fill: { color: accHex } });
          slide.addText(`"${sl.quote.text}"`, { x: 0.95, y: 1.85, w: 8.3, h: 1.5, fontSize: 20, italic: true, bold: true, color: fgHex });
          if (sl.quote.author) slide.addText(`— ${sl.quote.author}`, { x: 0.95, y: 3.45, w: 8.3, h: 0.45, fontSize: 14, bold: true, color: accHex });
        } else if (imgData) {
          const leftImg = lay === 'image_left';
          slide.addImage({ data: imgData, x: leftImg ? 0.65 : 5.75, y: 1.45, w: 3.6, h: 3.45, sizing: { type: 'cover', w: 3.6, h: 3.45 } });
          const bullets = (sl.bullets || []).map((b) => ({ text: String(b), options: { bullet: true, color: subHex, fontSize: 15, breakLine: true } }));
          if (bullets.length) slide.addText(bullets, { x: leftImg ? 4.55 : 0.65, y: 1.45, w: 4.8, h: 3.5, valign: 'top' });
        } else {
          const bullets = (sl.bullets || []).map((b) => ({ text: String(b), options: { bullet: true, color: subHex, fontSize: 16, breakLine: true } }));
          if (bullets.length) slide.addText(bullets, { x: 0.65, y: 1.45, w: 8.7, h: 3.5, valign: 'top' });
        }
        if (sl.notes) slide.addNotes(String(sl.notes));
      });
      const fname = (deck.title || 'presentation').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'presentation';
      await pptx.writeFile({ fileName: `${fname}.pptx` });
      ctx.showToast('Downloaded .pptx!');
    } catch {
      ctx.showToast('Failed to export .pptx');
    }
  }

  function renderSlideDeck() {
    if (!currentDeck || !pptPreviewWrap) return;
    const th = PPT_THEMES[pptThemeSelect?.value || 'dark'] || PPT_THEMES.dark;
    const allSlides = [
      { title: currentDeck.title || 'Presentation', subtitle: currentDeck.subtitle || '', coverImage: currentDeck.coverImage || '', isCover: true, notes: '' },
      ...(Array.isArray(currentDeck.slides) ? currentDeck.slides : [])
    ];
    currentSlideIdx = Math.max(0, Math.min(allSlides.length - 1, currentSlideIdx));
    const s = allSlides[currentSlideIdx];
    pptPreviewWrap.style.display = 'flex';
    pptPreviewWrap.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:6px;">
          <button type="button" class="btn" id="pptPrevBtn" style="height:28px;padding:0 10px;font-size:12px;" ${currentSlideIdx === 0 ? 'disabled' : ''}>&larr; Prev</button>
          <span style="font-size:12px;font-weight:700;color:var(--text-muted);">Slide ${currentSlideIdx + 1} / ${allSlides.length}</span>
          <button type="button" class="btn" id="pptNextBtn" style="height:28px;padding:0 10px;font-size:12px;" ${currentSlideIdx >= allSlides.length - 1 ? 'disabled' : ''}>Next &rarr;</button>
        </div>
        <button type="button" class="btn btn-accent" id="pptDownloadBtn" style="height:30px;padding:0 14px;font-size:12px;font-weight:700;">Download .pptx</button>
      </div>
      <div style="aspect-ratio:16/9;width:100%;border-radius:16px;background:${th.bg};color:${th.fg};border:1px solid var(--border-3);padding:28px 32px;display:flex;flex-direction:column;justify-content:space-between;gap:12px;box-shadow:0 18px 42px rgba(0,0,0,0.5);overflow:hidden;">
        ${renderSlideBodyHtml(s, currentSlideIdx, allSlides.length, th)}
      </div>
      ${s.notes ? `<div style="padding:10px 14px;border-radius:12px;background:rgba(255,255,255,0.04);border:1px solid var(--border-4);font-size:12px;color:var(--text-muted);"><strong>Speaker Notes:</strong> ${ctx.escapeHtml(s.notes)}</div>` : ''}
    `;
    pptPreviewWrap.querySelector('#pptPrevBtn')?.addEventListener('click', () => { currentSlideIdx--; renderSlideDeck(); });
    pptPreviewWrap.querySelector('#pptNextBtn')?.addEventListener('click', () => { currentSlideIdx++; renderSlideDeck(); });
    pptPreviewWrap.querySelector('#pptDownloadBtn')?.addEventListener('click', () => {
      exportDeckToPptx(currentDeck, pptThemeSelect?.value || 'dark');
    });
  }

  slidesBtn?.addEventListener('click', () => {
    slidesOpen = !slidesOpen;
    writingOpen = false;
    if (writingPane) writingPane.style.display = 'none';
    writingBtn?.classList.remove('btn-accent');
    if (slidesPane) slidesPane.style.display = slidesOpen ? 'flex' : 'none';
    if (msgsEl) msgsEl.style.display = slidesOpen ? 'none' : 'flex';
    if (composerWrap) composerWrap.style.display = slidesOpen ? 'none' : 'block';
    slidesBtn.classList.toggle('btn-accent', slidesOpen);
    if (chatTitleEl) chatTitleEl.textContent = slidesOpen ? 'PowerPoint Generator' : (activeThread()?.title || 'New Chat');
  });

  pptGenBtn?.addEventListener('click', async () => {
    if (pptBusy) return;
    const topic = (pptTopicInput?.value || '').trim();
    if (!topic) { ctx.showToast('Enter a presentation topic first'); return; }
    const count = Number(pptCountSelect?.value || 8);
    pptBusy = true;
    pptGenBtn.disabled = true;
    if (pptPreviewWrap) {
      pptPreviewWrap.style.display = 'flex';
      pptPreviewWrap.innerHTML = `<div style="display:flex;align-items:center;gap:8px;color:var(--text-muted);font-size:13px;"><span class="astra-star-spin">${STAR_SVG}</span><span>Building ${count}-slide PowerPoint deck...</span></div>`;
    }
    const prompt = `Create a ${count}-slide PowerPoint presentation about "${topic}". Return ONLY valid JSON with keys: "title" (string), "subtitle" (string), and "slides" (array of ${count} objects, each with "title" string, "bullets" array of 3-4 concise bullet strings, and "notes" 1-sentence speaker note).`;
    try {
      const doFetch = window.__astraFetchViaProxy || ((u, o) => fetch(u, o));
      const r = await doFetch('/api/ai/slides', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, count })
      });
      const j = await r.json().catch(() => ({}));
      if (j?.usage) updateUsageUi(j.usage);
      if (r.ok && j?.ok && j?.deck && Array.isArray(j.deck.slides)) {
        currentDeck = j.deck;
        currentSlideIdx = 0;
        renderSlideDeck();
      } else {
        pptPreviewWrap.innerHTML = `<div style="color:#f87171;font-size:13px;">${ctx.escapeHtml(j?.error || 'Could not generate slides. Try again.')}</div>`;
      }
    } catch {
      pptPreviewWrap.innerHTML = `<div style="color:#f87171;font-size:13px;">Network error generating slides.</div>`;
    } finally {
      pptBusy = false;
      pptGenBtn.disabled = false;
    }
  });
  wtTabDetector?.addEventListener('click', () => { wtMode = 'detector'; syncWtMode(); });
  wtTabRewrite?.addEventListener('click', () => { wtMode = 'rewrite'; syncWtMode(); });
  wtInput?.addEventListener('input', updateWtWords);
  wtClearBtn?.addEventListener('click', () => {
    if (wtInput) wtInput.value = '';
    if (wtResultBox) wtResultBox.style.display = 'none';
    updateWtWords();
  });
  wtPasteBtn?.addEventListener('click', async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (wtInput && clip) {
        wtInput.value = clip;
        updateWtWords();
        wtInput.focus();
      }
    } catch {
      ctx.showToast('Press Ctrl+V inside the box to paste');
    }
  });
  wtRunBtn?.addEventListener('click', async () => {
    if (wtBusy) return;
    const text = (wtInput?.value || '').trim();
    if (!text) {
      ctx.showToast('Paste some text first');
      return;
    }
    wtBusy = true;
    wtRunBtn.disabled = true;
    const isDet = wtMode === 'detector';
    const style = wtStyleSelect?.value || 'humanize';
    if (wtResultBox) {
      wtResultBox.style.display = 'flex';
      wtResultBox.innerHTML = `<div style="display:flex;align-items:center;gap:8px;color:var(--text-muted);font-size:13px;"><span class="astra-star-spin">${STAR_SVG}</span><span id="wtStatusTxt">${isDet ? 'Analyzing writing patterns...' : 'Rewriting with flagship writing model...'}</span></div>`;
    }
    const BEST_WRITING_MODEL = 'deepseek/deepseek-v4.1-flash';
    const prompt = isDet
      ? `Analyze the following text for AI-generation likelihood. Return ONLY valid JSON with keys: "aiPercent" (integer 0-100), "verdict" (short label like "Likely Human", "Mixed / Edited", or "Likely AI-Generated"), "summary" (2 concise sentences explaining perplexity, burstiness, and phrasing), and "signals" (array of up to 4 short bullet strings citing specific patterns).\n\nTEXT:\n${text.slice(0, 5000)}`
      : `Rewrite the following text in a "${style}" style. Preserve all core facts and meaning, vary sentence length naturally, avoid cliché AI filler phrases, and return ONLY the rewritten text.\n\nTEXT:\n${text.slice(0, 5000)}`;
    try {
      const doFetch = window.__astraFetchViaProxy || ((u, o) => fetch(u, o));
      const r = await doFetch('/api/ai/openrouter', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, model: BEST_WRITING_MODEL, mode: 'balanced', persona: 'astra', history: [] })
      }, () => {
        const st = container.querySelector('#wtStatusTxt');
        if (st) st.innerHTML = `<span class="astra-fix-row"><span>Failed to fetch, automatically fixing<span class="astra-fix-dots"><span>.</span><span>.</span><span>.</span></span></span></span>`;
      });
      const j = await r.json().catch(() => ({}));
      if (j?.usage) updateUsageUi(j.usage);
      const reply = (r.ok && j?.ok && j?.reply) ? j.reply.trim() : (j?.error || `Error (${r.status})`);
      if (isDet && r.ok && j?.ok) {
        let parsed = null;
        try {
          const m = reply.match(/\{[\s\S]*\}/);
          if (m) parsed = JSON.parse(m[0]);
        } catch {}
        if (parsed && Number.isFinite(Number(parsed.aiPercent))) {
          const pct = Math.max(0, Math.min(100, Math.round(Number(parsed.aiPercent))));
          const barColor = pct >= 65 ? '#ef4444' : pct >= 35 ? '#f59e0b' : '#22c55e';
          const signals = Array.isArray(parsed.signals) ? parsed.signals : [];
          wtResultBox.innerHTML = `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <div>
                <div style="font-size:11.5px;color:var(--text-muted);font-weight:600;">AI Detection Result</div>
                <div style="font-size:20px;font-weight:800;color:var(--bright-text);">${pct}% AI-Generated <span style="font-size:13px;font-weight:700;color:${barColor};margin-left:6px;">${ctx.escapeHtml(parsed.verdict || '')}</span></div>
              </div>
              <button type="button" class="btn" id="wtSendToRewriteBtn" style="height:30px;padding:0 12px;font-size:12px;">Rewrite / Humanize &rarr;</button>
            </div>
            <div style="height:7px;border-radius:999px;background:var(--bg-4-base);overflow:hidden;">
              <div style="height:100%;width:${pct}%;background:${barColor};border-radius:999px;transition:width 0.3s ease;"></div>
            </div>
            <div style="font-size:13px;color:var(--text);line-height:1.5;">${ctx.escapeHtml(parsed.summary || '')}</div>
            ${signals.length ? `<ul style="margin:0;padding-left:18px;font-size:12px;color:var(--text-muted);display:flex;flex-direction:column;gap:4px;">${signals.map((s) => `<li>${ctx.escapeHtml(s)}</li>`).join('')}</ul>` : ''}
          `;
          container.querySelector('#wtSendToRewriteBtn')?.addEventListener('click', () => {
            wtMode = 'rewrite';
            syncWtMode();
          });
        } else {
          wtResultBox.innerHTML = `<div style="font-size:13.5px;color:var(--bright-text);white-space:pre-wrap;line-height:1.55;">${formatAiText(reply)}</div>`;
        }
      } else {
        wtResultBox.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <span style="font-size:12px;font-weight:700;color:#38bdf8;">${isDet ? 'Analysis' : 'Rewritten Draft'}</span>
            <button type="button" class="btn" id="wtCopyOutBtn" style="height:26px;padding:0 10px;font-size:11.5px;gap:5px;">${COPY_SVG}<span>Copy</span></button>
          </div>
          <div id="wtOutText" style="font-size:13.8px;color:var(--bright-text);white-space:pre-wrap;line-height:1.6;">${ctx.escapeHtml(reply)}</div>
        `;
        container.querySelector('#wtCopyOutBtn')?.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(reply);
            ctx.showToast('Copied text');
          } catch {}
        });
      }
    } catch {
      if (wtResultBox) wtResultBox.innerHTML = `<div style="font-size:13px;color:#f87171;">Failed to fetch via direct, Scramjet, and Ultraviolet. Check your connection and retry.</div>`;
    } finally {
      wtBusy = false;
      wtRunBtn.disabled = false;
    }
  });

  upgradeBtn?.addEventListener('click', () => ctx.navigateRoute('/plans'));
  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value || '';
    renderThreadList();
  });

  Promise.all([
    fetch('/api/user/state', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null),
    fetch('/api/ai/usage', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null)
  ]).then(([st, us]) => {
    if (st && st.ok && Array.isArray(st.state?.aiThreads)) {
      threads = st.state.aiThreads.filter((t) => t && t.id && Array.isArray(t.messages));
      if (threads.length && !activeThreadId) activeThreadId = threads[0].id;
    }
    if (us && us.ok && us.usage) updateUsageUi(us.usage);
    renderThreadList();
    renderMessages();
  });

  function stopScreenShare() {
    if (pipWindow && !pipWindow.closed) {
      try { pipWindow.close(); } catch {}
    }
    pipWindow = null;
    window.__astraPipWindow = null;
    if (document.pictureInPictureElement === popoutVideo || document.pictureInPictureElement === screenVideo) {
      try { document.exitPictureInPicture().catch(() => {}); } catch {}
    }
    if (screenStream) {
      try { screenStream.getTracks().forEach((t) => t.stop()); } catch {}
      screenStream = null;
    }
    window.__astraScreenStream = null;
    if (screenVideo) screenVideo.srcObject = null;
    if (popoutVideo) popoutVideo.srcObject = null;
    if (screenBar) screenBar.style.display = 'none';
    if (screenPopout) screenPopout.style.display = 'none';
    if (shareBtn) {
      shareBtn.classList.remove('btn-accent');
      shareBtn.innerHTML = `${SCREEN_SVG}<span>Share Screen</span>`;
    }
  }

  function captureScreenFrame() {
    if (!screenStream || !screenVideo || screenVideo.readyState < 2) return null;
    try {
      const vw = screenVideo.videoWidth || 1280;
      const vh = screenVideo.videoHeight || 720;
      const scale = Math.min(1, 1280 / vw);
      const cw = Math.max(1, Math.round(vw * scale));
      const ch = Math.max(1, Math.round(vh * scale));
      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      canvas.getContext('2d').drawImage(screenVideo, 0, 0, cw, ch);
      return { base64: canvas.toDataURL('image/jpeg', 0.82), mimeType: 'image/jpeg' };
    } catch { return null; }
  }

  async function toggleScreenShare() {
    if (screenStream) { stopScreenShare(); return; }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      return ctx.showToast('Screen sharing is not supported in this browser.');
    }
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      window.__astraScreenStream = screenStream;
      const track = screenStream.getVideoTracks()[0];
      if (track) track.addEventListener('ended', stopScreenShare);
      if (screenVideo) screenVideo.srcObject = screenStream;
      if (popoutVideo) popoutVideo.srcObject = screenStream;
      if (screenBar) screenBar.style.display = 'flex';
      if (shareBtn) {
        shareBtn.classList.add('btn-accent');
        shareBtn.innerHTML = `${SCREEN_SVG}<span>Sharing</span>`;
      }
    } catch (err) {
      const isBlocked = err && (err.name === 'NotAllowedError' || /not supported/i.test(err.message || ''));
      const msg = isBlocked
        ? 'Screen share blocked by browser — press Ctrl+V to paste a screenshot instead'
        : ((err && err.message) ? `Screen share failed: ${err.message}` : 'Screen share cancelled');
      ctx.showToast(msg);
    }
  }
  if (screenStream) {
    if (screenVideo) screenVideo.srcObject = screenStream;
    if (popoutVideo) popoutVideo.srcObject = screenStream;
    if (screenBar) screenBar.style.display = 'flex';
    if (shareBtn) {
      shareBtn.classList.add('btn-accent');
      shareBtn.innerHTML = `${SCREEN_SVG}<span>Sharing</span>`;
    }
  }
  if (screenPopout && screenPopout.parentElement !== document.body) {
    document.body.appendChild(screenPopout);
  }
  async function openOsPopout() {
    if (!screenStream) return;
    if (window.documentPictureInPicture && typeof window.documentPictureInPicture.requestWindow === 'function') {
      try {
        if (pipWindow && !pipWindow.closed) { pipWindow.focus(); return; }
        const w = await window.documentPictureInPicture.requestWindow({ width: 440, height: 540 });
        pipWindow = w;
        window.__astraPipWindow = w;
        const d = w.document;
        const pMeta = getPersonaMeta(selectedPersona);
        d.title = pMeta.label || 'Astra AI';
        d.body.style.cssText = 'margin:0;background:#0b0b10;color:#f4f4f8;font-family:Inter,system-ui,-apple-system,sans-serif;display:flex;flex-direction:column;height:100vh;overflow:hidden;';
        d.body.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:#111117;border-bottom:1px solid rgba(255,255,255,0.08);">
            <div style="display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:800;">
              <span style="display:inline-flex;align-items:center;">${pMeta.icon || STAR_SVG}</span>
              <span>${ctx.escapeHtml(pMeta.label)}</span>
              <span style="display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:600;color:#4ade80;padding:2px 7px;border-radius:999px;background:rgba(34,197,94,0.12);border:1px solid rgba(34,197,94,0.28);">
                <span style="width:6px;height:6px;border-radius:50%;background:#22c55e;"></span>Screen Live
              </span>
            </div>
            <button id="pipStop" style="border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.06);color:#f4f4f6;border-radius:999px;padding:4px 11px;font-size:11.5px;font-weight:600;cursor:pointer;">Stop</button>
          </div>
          <div id="pipAns" style="flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:14px;font-size:13.5px;line-height:1.55;color:#f4f4f6;"></div>
          <div style="padding:10px 12px 12px;background:#0b0b10;">
            <form id="pipForm" style="display:flex;align-items:center;gap:8px;padding:7px 8px 7px 14px;border-radius:999px;background:#16161b;border:1px solid rgba(255,255,255,0.12);box-shadow:0 6px 22px rgba(0,0,0,0.45);">
              <input id="pipInp" type="text" placeholder="Message ${ctx.escapeHtml(pMeta.label)}..." autocomplete="off" style="flex:1;min-width:0;background:transparent;border:none;outline:none;color:#f4f4f6;font-size:13.5px;" />
              <button type="submit" style="width:30px;height:30px;border-radius:50%;border:none;background:#f4f4f6;color:#09090c;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;">${SEND_SVG}</button>
            </form>
          </div>
        `;
        const ans = d.getElementById('pipAns');
        const renderPipMsgs = (thinking = false) => {
          if (!ans) return;
          const cur = activeThread();
          const msgs = cur ? cur.messages : [];
          if (!msgs.length && !thinking) {
            ans.innerHTML = `<div style="margin:auto;text-align:center;color:#9ca3af;font-size:13px;display:flex;flex-direction:column;align-items:center;gap:8px;"><div style="transform:scale(1.3);">${pMeta.icon || STAR_SVG}</div><div style="font-weight:700;color:#f4f4f6;">${ctx.escapeHtml(pMeta.hero)}</div><div>Ask anything — your screen is shared in the background.</div></div>`;
            return;
          }
          ans.innerHTML = msgs.slice(-20).map((m) => {
            if (m.role === 'user') {
              return `<div style="align-self:flex-end;max-width:78%;padding:9px 14px;border-radius:18px;background:#1d1e24;color:#f4f4f6;white-space:pre-wrap;word-break:break-word;">${ctx.escapeHtml(m.text)}</div>`;
            }
            const meta = getModelMeta(m.model || selectedModel);
            const mP = getPersonaMeta(m.persona || selectedPersona);
            const av = mP.id !== 'astra' ? mP.icon : meta.logo;
            const sec = m.elapsedMs ? `Thought for ${(m.elapsedMs / 1000).toFixed(1)}s` : '';
            return `<div style="align-self:flex-start;width:100%;display:flex;align-items:flex-start;gap:10px;">
              <div style="margin-top:3px;flex-shrink:0;">${av}</div>
              <div style="flex:1;min-width:0;">
                ${sec ? `<div style="display:inline-block;margin-bottom:4px;padding:1px 8px;border-radius:999px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1);font-size:10.5px;color:#9ca3af;">${sec}</div>` : ''}
                <div style="padding:8px 12px;border-radius:14px;background:rgba(56,189,248,0.07);border:1px solid rgba(56,189,248,0.28);box-shadow:0 0 18px rgba(56,189,248,0.18);text-shadow:0 0 10px rgba(56,189,248,0.3);white-space:pre-wrap;word-break:break-word;">${formatAiText(m.text)}</div>
              </div>
            </div>`;
          }).join('') + (thinking ? `<div style="color:#9ca3af;font-size:12.5px;">Thinking...</div>` : '');
          ans.scrollTop = ans.scrollHeight;
        };
        renderPipMsgs(false);
        d.getElementById('pipStop')?.addEventListener('click', () => { stopScreenShare(); });
        d.getElementById('pipForm')?.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const inp = d.getElementById('pipInp');
          const q = inp?.value.trim();
          if (!q || busy) return;
          inp.value = '';
          let cur = activeThread();
          if (!cur) {
            cur = { id: 't_' + Date.now().toString(36), title: q.slice(0, 42), updatedAt: Date.now(), messages: [] };
            threads.unshift(cur);
            activeThreadId = cur.id;
          }
          const priorHistory = cur.messages.slice(-10);
          cur.messages.push({ role: 'user', text: q });
          cur.updatedAt = Date.now();
          renderPipMsgs(true);
          const frame = captureScreenFrame();
          await sendToAi(cur, q, priorHistory, frame);
          renderPipMsgs(false);
        });
        w.addEventListener('pagehide', () => { pipWindow = null; window.__astraPipWindow = null; });
        return;
      } catch {}
    }
    if (screenPopout) screenPopout.style.display = 'flex';
    if (screenBar) screenBar.style.display = 'none';
    try {
      if (popoutVideo && typeof popoutVideo.requestPictureInPicture === 'function') {
        await popoutVideo.requestPictureInPicture();
      }
    } catch {}
  }

  shareBtn?.addEventListener('click', toggleScreenShare);
  container.querySelector('#aiQuickScreenBtn')?.addEventListener('click', toggleScreenShare);
  container.querySelector('#aiStopScreenBtn')?.addEventListener('click', stopScreenShare);
  container.querySelector('#aiPopoutStopBtn')?.addEventListener('click', stopScreenShare);
  container.querySelector('#aiPopoutScreenBtn')?.addEventListener('click', openOsPopout);
  container.querySelector('#aiPopoutDockBtn')?.addEventListener('click', () => {
    if (screenPopout) screenPopout.style.display = 'none';
    if (screenStream && screenBar) screenBar.style.display = 'flex';
  });
  container.querySelector('#aiPopoutPipBtn')?.addEventListener('click', async () => {
    try {
      if (popoutVideo && typeof popoutVideo.requestPictureInPicture === 'function') {
        await popoutVideo.requestPictureInPicture();
      } else {
        ctx.showToast('Floating window is already active');
      }
    } catch {
      ctx.showToast('Picture-in-Picture blocked by browser');
    }
  });
  const popoutPromptEl = container.querySelector('#aiPopoutPrompt');
  const sendPopoutPrompt = () => {
    const q = popoutPromptEl?.value.trim();
    if (!q || busy) return;
    if (input) input.value = q;
    popoutPromptEl.value = '';
    form?.requestSubmit();
  };
  container.querySelector('#aiPopoutAskBtn')?.addEventListener('click', sendPopoutPrompt);
  popoutPromptEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); sendPopoutPrompt(); }
  });
  const dragHead = container.querySelector('#aiPopoutDrag');
  if (dragHead && screenPopout) {
    let dragging = false;
    let dx = 0;
    let dy = 0;
    dragHead.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      dragging = true;
      const rect = screenPopout.getBoundingClientRect();
      dx = e.clientX - rect.left;
      dy = e.clientY - rect.top;
      screenPopout.style.right = 'auto';
      screenPopout.style.bottom = 'auto';
      screenPopout.style.left = rect.left + 'px';
      screenPopout.style.top = rect.top + 'px';
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      screenPopout.style.left = Math.max(8, Math.min(window.innerWidth - 310, e.clientX - dx)) + 'px';
      screenPopout.style.top = Math.max(8, Math.min(window.innerHeight - 200, e.clientY - dy)) + 'px';
    });
    window.addEventListener('mouseup', () => { dragging = false; });
  }
  container.querySelector('#aiToggleSideBtn')?.addEventListener('click', () => {
    if (sidebar) sidebar.style.display = sidebar.style.display === 'none' ? 'flex' : 'none';
  });
  container.querySelector('#aiNewChatBtn')?.addEventListener('click', () => {
    activeThreadId = '';
    renderThreadList();
    renderMessages();
    input?.focus();
  });
  container.querySelector('#aiExportBtn')?.addEventListener('click', () => {
    const cur = activeThread();
    if (!cur || !cur.messages.length) return ctx.showToast('No messages to export');
    const md = [`# ${cur.title || 'Astra AI Chat'}\n`].concat(
      cur.messages.map((m) => `### ${m.role === 'user' ? 'You' : 'Astra AI'}\n${m.text}\n`)
    ).join('\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(cur.title || 'astra-chat').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 32)}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  });

  container.querySelector('#aiAttachBtn')?.addEventListener('click', () => fileInput?.click());
  container.querySelector('#aiAttachRm')?.addEventListener('click', () => {
    pendingImg = null;
    attachPreview.style.display = 'none';
    if (fileInput) fileInput.value = '';
  });
  fileInput?.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      pendingImg = { base64: dataUrl, mimeType: f.type || 'image/png' };
      attachImg.src = dataUrl;
      attachPreview.style.display = 'flex';
    };
    reader.readAsDataURL(f);
  });

  const onPaste = (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const item of items) {
      if (item.type && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (!f) continue;
        e.preventDefault();
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          pendingImg = { base64: dataUrl, mimeType: f.type || 'image/png' };
          attachImg.src = dataUrl;
          attachPreview.style.display = 'flex';
          ctx.showToast('Screenshot pasted');
        };
        reader.readAsDataURL(f);
        break;
      }
    }
  };
  input?.addEventListener('paste', onPaste);

  input?.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(130, input.scrollHeight) + 'px';
  });
  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form?.requestSubmit();
    }
  });

  const STOP_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>`;

  async function sendToAi(cur, prompt, priorHistory, imgPayload) {
    busy = true;
    activeAbortCtrl = new AbortController();
    thinkStartMs = performance.now();
    const isSlidesMode = selectedMode === 'slides';
    const stages = isSlidesMode
      ? ['Planning slides...', 'Building PowerPoint with DeepSeek...']
      : (imgPayload
        ? ['Scanning screen...', 'Reading visual details...', 'Answering...']
        : ['Thinking...', 'Drafting answer...']);
    thinkStageText = stages[0];
    clearInterval(thinkTimerId);
    thinkTimerId = setInterval(() => {
      const elapsed = (performance.now() - thinkStartMs) / 1000;
      const timerEl = container.querySelector('#aiThinkTimer');
      const stageEl = container.querySelector('#aiThinkStage');
      if (timerEl) timerEl.textContent = `${elapsed.toFixed(1)}s`;
      const stageIdx = Math.min(stages.length - 1, Math.floor(elapsed / 1.4));
      thinkStageText = stages[stageIdx];
      if (stageEl) stageEl.textContent = thinkStageText;
    }, 100);

    if (sendBtn) {
      sendBtn.disabled = false;
      sendBtn.title = 'Stop generating';
      sendBtn.innerHTML = STOP_SVG;
    }
    renderThreadList();
    renderMessages();
    try {
      const doFetch = window.__astraFetchViaProxy || ((u, o) => fetch(u, o));
      if (isSlidesMode) {
        const slideModel = selectedModel === 'auto' ? 'deepseek/deepseek-v4.1-flash' : selectedModel;
        const r = await doFetch('/api/ai/slides', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          signal: activeAbortCtrl.signal,
          body: JSON.stringify({ topic: prompt, count: Number(pptCountSelect?.value || 8), model: slideModel })
        });
        const j = await r.json().catch(() => ({}));
        const elapsedMs = Math.max(100, Math.round(performance.now() - thinkStartMs));
        if (j && j.usage) updateUsageUi(j.usage);
        if (r.ok && j && j.ok && j.deck && Array.isArray(j.deck.slides)) {
          cur.messages.push({
            role: 'model',
            text: `Generated presentation: **${j.deck.title}** (${j.deck.slides.length} slides).`,
            deck: j.deck,
            deckIdx: 0,
            deckTheme: pptThemeSelect?.value || 'dark',
            model: slideModel,
            persona: selectedPersona,
            elapsedMs
          });
        } else {
          cur.messages.push({ role: 'model', text: j?.error || `Error (${r.status})`, model: slideModel, persona: selectedPersona, elapsedMs });
        }
        cur.updatedAt = Date.now();
        saveThreadsToServer();
      } else {
        const r = await doFetch('/api/ai/openrouter', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          signal: activeAbortCtrl.signal,
          body: JSON.stringify({
            prompt,
            model: selectedModel,
            mode: selectedMode,
            persona: selectedPersona,
            history: priorHistory,
            stream: true,
            imageBase64: imgPayload ? imgPayload.base64 : '',
            mimeType: imgPayload ? imgPayload.mimeType : ''
          })
        }, () => {
          const stageEl = container.querySelector('#aiThinkStage');
          if (stageEl) {
            stageEl.innerHTML = `<span class="astra-fix-row"><span>Failed to fetch, automatically fixing<span class="astra-fix-dots"><span>.</span><span>.</span><span>.</span></span></span></span>`;
          }
        });
        const ct = String(r.headers.get('content-type') || '').toLowerCase();
        if (r.ok && ct.includes('text/event-stream') && r.body) {
          const reader = r.body.getReader();
          const dec = new TextDecoder();
          let buf = '';
          let streamMsg = null;
          let liveAnswerEl = null;
          let rafId = 0;
          let doneMeta = null;
          const flushStreamDom = () => {
            rafId = 0;
            if (!streamMsg) return;
            if (!liveAnswerEl) {
              const allAns = msgsEl.querySelectorAll('.astra-ai-answer');
              liveAnswerEl = allAns[allAns.length - 1] || null;
            }
            if (liveAnswerEl) {
              liveAnswerEl.innerHTML = formatAiText(streamMsg.text);
              msgsEl.scrollTop = msgsEl.scrollHeight;
            }
          };
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop() || '';
            for (const rawLine of lines) {
              const line = rawLine.trim();
              if (!line.startsWith('data:')) continue;
              const payload = line.slice(5).trim();
              if (!payload) continue;
              try {
                const ev = JSON.parse(payload);
                if (ev.delta) {
                  if (!streamMsg) {
                    clearInterval(thinkTimerId);
                    thinkTimerId = null;
                    streamMsg = { role: 'model', text: ev.delta, model: selectedModel, persona: selectedPersona };
                    cur.messages.push(streamMsg);
                    renderMessages();
                    const thinkRow = msgsEl.querySelector('#aiThinkingRow');
                    if (thinkRow) thinkRow.style.display = 'none';
                    const allAns = msgsEl.querySelectorAll('.astra-ai-answer');
                    liveAnswerEl = allAns[allAns.length - 1] || null;
                  } else {
                    streamMsg.text += ev.delta;
                    if (!rafId) rafId = requestAnimationFrame(flushStreamDom);
                  }
                } else if (ev.done) {
                  doneMeta = ev;
                }
              } catch {}
            }
          }
          if (rafId) { cancelAnimationFrame(rafId); flushStreamDom(); }
          const elapsedMs = Math.max(100, Math.round(performance.now() - thinkStartMs));
          if (doneMeta?.usage) updateUsageUi(doneMeta.usage);
          if (streamMsg) {
            streamMsg.elapsedMs = elapsedMs;
            streamMsg.model = doneMeta?.routedModel || selectedModel;
            if (!streamMsg.text.trim()) streamMsg.text = 'No response generated.';
          } else {
            cur.messages.push({ role: 'model', text: 'No response generated.', model: doneMeta?.routedModel || selectedModel, persona: selectedPersona, elapsedMs });
          }
          cur.updatedAt = Date.now();
          saveThreadsToServer();
        } else {
          const j = await r.json().catch(() => ({}));
          const elapsedMs = Math.max(100, Math.round(performance.now() - thinkStartMs));
          if (r.status === 401) ctx.showToast('Session expired — reload and sign in again');
          if (j && j.usage) updateUsageUi(j.usage);
          const reply = (r.ok && j && j.ok && j.reply)
            ? j.reply
            : (r.status === 401 ? 'Your session expired after a server update. Reload the page and sign back in to continue.' : (j.error || `Error (${r.status})`));
          cur.messages.push({ role: 'model', text: reply, model: (j.routedModel || selectedModel), persona: selectedPersona, elapsedMs, reasoning_details: j.reasoning_details || undefined });
          cur.updatedAt = Date.now();
          saveThreadsToServer();
        }
      }
    } catch (err) {
      const elapsedMs = Math.max(100, Math.round(performance.now() - thinkStartMs));
      const stopped = err?.name === 'AbortError';
      const lastMsg = cur.messages[cur.messages.length - 1];
      if (stopped && lastMsg && lastMsg.role === 'model') {
        lastMsg.elapsedMs = elapsedMs;
      } else {
        cur.messages.push({ role: 'model', text: stopped ? 'Generation stopped.' : 'Failed to fetch via direct, Scramjet, and Ultraviolet. Check your connection and retry.', model: selectedModel, persona: selectedPersona, elapsedMs });
      }
    } finally {
      clearInterval(thinkTimerId);
      thinkTimerId = null;
      activeAbortCtrl = null;
      busy = false;
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.title = 'Send';
        sendBtn.innerHTML = SEND_SVG;
      }
      renderThreadList();
      renderMessages();
    }
  }

  async function regenerateLast() {
    if (busy) return;
    const cur = activeThread();
    if (!cur || cur.messages.length < 2) return;
    if (cur.messages[cur.messages.length - 1].role === 'model') cur.messages.pop();
    const lastUser = cur.messages[cur.messages.length - 1];
    if (!lastUser || lastUser.role !== 'user') return;
    const priorHistory = cur.messages.slice(0, -1).slice(-10);
    await sendToAi(cur, lastUser.text, priorHistory, null);
  }

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) {
      try { activeAbortCtrl?.abort(); } catch {}
      return;
    }
    const prompt = input.value.trim();
    if (input) input.style.height = 'auto';
    const screenFrame = !pendingImg ? captureScreenFrame() : null;
    const imgPayload = pendingImg || screenFrame;
    if (!prompt && !imgPayload) return;

    let cur = activeThread();
    if (!cur) {
      cur = {
        id: 't_' + Date.now().toString(36),
        title: (prompt || 'Screen Help').slice(0, 42),
        updatedAt: Date.now(),
        messages: []
      };
      threads.unshift(cur);
      activeThreadId = cur.id;
    }

    const userText = prompt || (screenFrame ? '[Screen captured]' : '[Image attached]');
    const priorHistory = cur.messages.slice(-10);
    cur.messages.push({ role: 'user', text: userText });
    cur.updatedAt = Date.now();
    input.value = '';
    input.style.height = 'auto';
    pendingImg = null;
    attachPreview.style.display = 'none';
    if (fileInput) fileInput.value = '';

    await sendToAi(cur, prompt, priorHistory, imgPayload);
  });

  renderThreadList();
  renderMessages();

  return () => {
    clearInterval(thinkTimerId);
    document.removeEventListener('click', closeMenuOnDoc);
    window.removeEventListener('pointermove', onPointerMove);
    if (cursorBadge) cursorBadge.style.display = 'none';
  };
}
