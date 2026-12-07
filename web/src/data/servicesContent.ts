// Content for the public service detail pages (/services/:slug).
//
// Photos live in /public/assets/services/photos as WebP in two sizes:
//   <slug>-<n>-lg.webp  1200x750  (hero / large slots)
//   <slug>-<n>-sm.webp   640x400  (cards, phones)
// They come from Unsplash (free license); see photos/CREDITS.md.
//
// This file holds the English text. Translations live in src/i18n/messages/<lang>.ts
// under `services[slug]` (shape: ServiceText) and are applied with localizeService().
import { mergeMessages, type DeepPartial } from '../i18n';

export interface ServiceFAQ {
  q: string;
  a: string;
}

export interface ServiceImage {
  src: string;
  srcSmall: string;
  alt: string;
  caption?: string;
}

export interface ServiceStep {
  title: string;
  detail: string;
}

export interface ServiceExample {
  name: string;
  place: string;
  problem: string;
  action: string;
  assistance: string;
  result: string;
}

export interface ServiceContent {
  id: string;
  slug: string;
  title: string;
  titleTe: string;
  shortProposition: string;
  explanation: string;
  primaryCTA: string;
  secondaryCTA?: string;
  /** Another service slug, or 'call' for the farmer helpline. */
  secondaryTarget?: string;

  hero: ServiceImage;
  gallery: ServiceImage[];

  quickFacts: { label: string; value: string }[];

  problemHeading: string;
  problems: string[];

  workflowSteps: ServiceStep[];

  outputs: string[];
  targetAudience: string[];
  timing: string;

  example: ServiceExample;

  provider: string;
  requirements: string[];
  trustElements: string[];

  faqs: ServiceFAQ[];
  relatedServices: string[];

  metaTitle: string;
  metaDescription: string;
}

const photo = (slug: string, n: number, alt: string, caption?: string): ServiceImage => ({
  src: `/assets/services/photos/${slug}-${n}-lg.webp`,
  srcSmall: `/assets/services/photos/${slug}-${n}-sm.webp`,
  alt,
  caption,
});

const LANGUAGES = 'Telugu, Hindi, English';

export const servicesContent: Record<string, ServiceContent> = {
  'crop-planning': {
    id: 'crop-planning',
    slug: 'crop-planning',
    title: 'Crop and Orchard Planning',
    titleTe: 'పంట మరియు తోట ప్రణాళిక',
    shortProposition: 'Decide what to grow before you spend on seed.',
    explanation:
      'Tell us about your land, water and budget. We help you pick crops that suit your soil and season, plan spacing for orchards, and lay out the whole season from land preparation to harvest.',
    primaryCTA: 'Start planning in the app',
    secondaryCTA: 'Talk to an expert',
    secondaryTarget: 'expert-consultancy',

    hero: photo('crop-planning', 1, 'A ploughed field ready for sowing'),
    gallery: [
      photo('crop-planning', 2, 'Green paddy fields divided by bunds', 'Plans account for your water source: borewell, canal or rain.'),
      photo('crop-planning', 3, 'A farmer working a field with a hoe', 'Small holdings get plans sized for what one family can manage.'),
    ],

    quickFacts: [
      { label: 'Covers', value: 'Field crops & orchards' },
      { label: 'You get', value: 'A season-long plan' },
      { label: 'Languages', value: LANGUAGES },
    ],

    problemHeading: 'Most crop losses start with the choice of crop.',
    problems: [
      'Sowing what the neighbour sowed, without checking your own soil or water.',
      'Running out of water halfway through the season.',
      'Orchards planted too close, which cuts yield for years.',
      'Input costs that turn out higher than the crop earns.',
      'No one to ask before making a decision that lasts a whole season.',
    ],

    workflowSteps: [
      { title: 'Add your farm', detail: 'Village, land size, and the crops you grew in the last two seasons.' },
      { title: 'Describe soil and water', detail: 'Soil type or a soil test report, and whether you rely on borewell, canal or rain.' },
      { title: 'Compare crop options', detail: 'See suitable crops for the coming season with expected costs, duration and risks.' },
      { title: 'Check with an expert', detail: 'If you want, an agronomist reviews the plan with you before you commit.' },
      { title: 'Follow the calendar', detail: 'Get a week-by-week plan: land preparation, sowing, nutrition, protection and harvest.' },
    ],

    outputs: [
      'Crops that suit your soil, water and season',
      'Orchard layout with spacing and plant count per acre',
      'Week-by-week cultivation calendar',
      'Rough input budget for seed, fertilizer and labour',
      'Expected harvest window',
      'Option to have an expert review the plan',
    ],

    targetAudience: [
      'Farmers deciding on a crop for kharif or rabi',
      'Anyone planting mango, guava, sweet orange or other orchards',
      'Farmers moving away from cotton or paddy',
      'New or young farmers',
      'Small holders who need to make every acre count',
    ],

    timing: 'Four to six weeks before the season, while there is still time to arrange seed, water and labour. For orchards, before you dig the first pit.',

    example: {
      name: 'Ramesh',
      place: '3 acres, rainfed, Nalgonda',
      problem: 'Ramesh had grown cotton for years, but rains were getting less reliable and his costs kept rising.',
      action: 'He added his farm in the app with his soil type and the fact that he had no borewell.',
      assistance: 'The plan suggested red gram intercropped with jowar, which needs less water, and gave him a sowing window and spacing.',
      result: 'He spent less on inputs and still harvested in a dry year when his cotton would likely have struggled.',
    },

    provider: 'Kissan Mithar agronomists, using crop and soil guidance for Telangana and Andhra Pradesh.',

    requirements: [
      'Village and district',
      'Land size in acres',
      'Crops grown in the last one or two seasons',
      'Soil type, or a soil test report if you have one',
      'Water source: borewell, canal or rainfed',
      'Rough budget for the season',
    ],

    trustElements: [
      'Recommendations are reviewed by agriculture experts',
      'We do not sell seed, so we have no reason to push a particular crop',
      'Your farm details are not shared without your permission',
    ],

    faqs: [
      { q: 'What do I need to start?', a: 'Your village, land size and water source are enough for a first plan. A soil test report makes it more accurate.' },
      { q: 'Does it work for orchards?', a: 'Yes. For mango, guava, sweet orange and other fruit trees the plan includes spacing, pit size and plant count per acre.' },
      { q: 'How quickly do I get a plan?', a: 'Basic recommendations appear in the app right away. An expert review takes longer, depending on demand.' },
      { q: 'I do not have a soil test. What then?', a: 'Choose your soil type from the list (black, red, sandy and so on). The app also tells you where to get a soil test nearby.' },
      { q: 'Which languages can I use?', a: `${LANGUAGES}.` },
    ],

    relatedServices: ['govt-schemes', 'fertilizer-guide', 'expert-consultancy'],

    metaTitle: 'Crop and Orchard Planning | Kissan Mithar',
    metaDescription: 'Choose crops that suit your soil, water and season, plan orchard spacing, and get a week-by-week cultivation calendar from Kissan Mithar.',
  },

  'expert-consultancy': {
    id: 'expert-consultancy',
    slug: 'expert-consultancy',
    title: 'Expert Consultancy',
    titleTe: 'నిపుణుల సలహా',
    shortProposition: 'Talk to an agriculture scientist, not a shopkeeper.',
    explanation:
      'Call, chat or video-call a verified agronomist. Show them the crop, describe what you see, and get clear advice on what to do and what not to spend money on.',
    primaryCTA: 'Book a call in the app',
    secondaryCTA: 'Call the helpline',
    secondaryTarget: 'call',

    hero: photo('expert-consultancy', 1, 'A farmer holding a bunch of harvested crop in a field'),
    gallery: [
      photo('expert-consultancy', 2, 'Portrait of an older farmer in a field', 'Experts speak your language and know local crops.'),
      photo('expert-consultancy', 3, 'A farmer smiling while standing in a green field', 'A short video call can save a full season.'),
    ],

    quickFacts: [
      { label: 'Talk by', value: 'Call, chat or video' },
      { label: 'You get', value: 'Written advice after the call' },
      { label: 'Languages', value: LANGUAGES },
    ],

    problemHeading: 'Wrong advice is expensive.',
    problems: [
      'Three shops recommend three different sprays for the same problem.',
      'Symptoms like yellowing or wilting can have many different causes.',
      'Agriculture officers are hard to reach when you need them.',
      'Videos online are often about other crops, other climates or other countries.',
    ],

    workflowSteps: [
      { title: 'Pick a topic', detail: 'Disease, pests, nutrition, irrigation, or planning a new crop.' },
      { title: 'Describe and upload', detail: 'Write or record what you see and add a few clear photos of the affected plants.' },
      { title: 'Choose how to talk', detail: 'Phone call, chat or video call, at a time that suits you.' },
      { title: 'Talk to the expert', detail: 'They ask questions, look at the crop with you, and explain the cause.' },
      { title: 'Get written advice', detail: 'What to apply, how much, when, and what to watch for next. Saved in the app.' },
    ],

    outputs: [
      'One-to-one consultation with a verified expert',
      'Diagnosis of what is wrong with the crop',
      'Written prescription with doses and timing',
      'Advice on what not to buy',
      'Follow-up if the problem continues',
    ],

    targetAudience: [
      'Farmers with a problem they cannot identify',
      'Farmers who want a second opinion before a costly spray',
      'Growers trying a new crop or method',
      'Orchard and horticulture farmers',
    ],

    timing: 'As soon as you notice something unusual in the crop. Early diagnosis is cheaper to treat. Also before big decisions such as a new orchard or a change of crop.',

    example: {
      name: 'Sunita',
      place: 'Tomato, 1.5 acres, Kurnool',
      problem: 'Her tomato leaves were turning yellow, and local shops recommended three different sprays costing over ₹3,000.',
      action: 'She booked a video call and showed the expert the leaves and the stems.',
      assistance: 'The expert identified a magnesium deficiency, not a disease, and recommended a low-cost foliar spray.',
      result: 'The plants recovered within two weeks and she avoided spending on sprays she did not need.',
    },

    provider: 'Verified agronomists and agriculture scientists working with Kissan Mithar.',

    requirements: [
      'A clear description of the problem',
      'Photos or a short video of the affected plants',
      'What you have already sprayed or applied',
      'Crop name and age (days after sowing)',
    ],

    trustElements: [
      'Every expert is verified before joining',
      'Advice is saved in the app for later reference',
      'Experts do not earn commission on products they recommend',
    ],

    faqs: [
      { q: 'Who are the experts?', a: 'Agronomists and agriculture scientists with field experience in Telangana and Andhra Pradesh crops.' },
      { q: 'Can I talk in Telugu?', a: 'Yes. You can choose an expert who speaks Telugu, Hindi or English.' },
      { q: 'How long is a consultation?', a: 'Usually 15 to 30 minutes, depending on the problem.' },
      { q: 'Should I choose video?', a: 'For diseases and pests, yes. Seeing the plant helps the expert a lot. For planning questions a phone call is enough.' },
      { q: 'Will I get the advice in writing?', a: 'Yes. A written prescription is saved in the app after the call.' },
    ],

    relatedServices: ['disease-help', 'fertilizer-guide', 'crop-planning'],

    metaTitle: 'Talk to an Agriculture Expert | Kissan Mithar',
    metaDescription: 'Call, chat or video-call verified agronomists for crop disease diagnosis, nutrition advice and farm planning, in Telugu, Hindi or English.',
  },

  'fertilizer-guide': {
    id: 'fertilizer-guide',
    slug: 'fertilizer-guide',
    title: 'Fertilizer Guide',
    titleTe: 'ఎరువుల మార్గదర్శి',
    shortProposition: 'The right fertilizer, in the right amount, at the right time.',
    explanation:
      'Get crop-wise doses and schedules based on your crop, its age and your soil. Stop guessing, stop over-applying urea, and spend only on what the field actually needs.',
    primaryCTA: 'Get my fertilizer schedule',
    secondaryCTA: 'Talk to an expert',
    secondaryTarget: 'expert-consultancy',

    hero: photo('fertilizer-guide', 1, 'Close-up of white fertilizer granules'),
    gallery: [
      photo('fertilizer-guide', 2, 'Hands holding a handful of compost', 'Organic manure and compost are part of every schedule.'),
      photo('fertilizer-guide', 3, 'Hands planting a seedling in dark soil', 'Basal doses at sowing set up the whole season.'),
    ],

    quickFacts: [
      { label: 'Based on', value: 'Crop, stage and soil' },
      { label: 'You get', value: 'Doses per acre, with dates' },
      { label: 'Languages', value: LANGUAGES },
    ],

    problemHeading: 'Too much fertilizer costs money. Too little costs yield.',
    problems: [
      'Applying the same dose of urea and DAP to every crop.',
      'Buying whatever the dealer recommends, including products you may not need.',
      'Missing micronutrients like zinc and boron, which shows up as poor yield.',
      'Soil getting harder and less fertile year after year.',
    ],

    workflowSteps: [
      { title: 'Choose your crop', detail: 'Select the crop and the date of sowing or transplanting.' },
      { title: 'Add soil details', detail: 'Upload a soil health card or choose your soil type.' },
      { title: 'Get your schedule', detail: 'See basal and top-dressing doses per acre, and when to apply each one.' },
      { title: 'Get reminders', detail: 'The app reminds you a few days before each application.' },
    ],

    outputs: [
      'Basal and top-dressing doses per acre',
      'Application dates based on crop age',
      'Micronutrient recommendations',
      'Organic and bio-fertilizer options',
      'Approximate cost of the full schedule',
    ],

    targetAudience: [
      'Paddy, cotton, maize and chilli farmers',
      'Vegetable and orchard growers',
      'Farmers with a soil health card who want to use it',
      'Anyone trying to cut fertilizer costs',
    ],

    timing: 'Before sowing, so you can plan the basal dose, and then throughout the season for top dressing.',

    example: {
      name: 'Venkatesh',
      place: 'Paddy, 4 acres, Nizamabad',
      problem: 'He was applying four bags of urea per acre because that is what he had always done.',
      action: 'He entered his crop, transplanting date and soil health card values in the app.',
      assistance: 'The schedule split nitrogen into three timed doses, added zinc at transplanting, and cut total urea per acre.',
      result: 'He spent less on fertilizer, the crop lodged less, and his yield held steady.',
    },

    provider: 'Schedules prepared by agronomists using state agriculture university recommendations.',

    requirements: [
      'Crop name and variety, if known',
      'Date of sowing or transplanting',
      'Soil health card, or your soil type',
      'Fertilizers already applied this season',
    ],

    trustElements: [
      'Doses follow published agricultural recommendations',
      'We do not sell fertilizer',
      'Organic options are shown alongside chemical ones',
    ],

    faqs: [
      { q: 'Do I need a soil test?', a: 'No, but it helps. Without one, the schedule uses typical values for your soil type and area.' },
      { q: 'Does it cover organic farming?', a: 'Yes. You can ask for an organic-only schedule using manure, compost and bio-fertilizers.' },
      { q: 'Which crops are covered?', a: 'Major field crops such as paddy, cotton, maize, chilli and pulses, plus common vegetables and fruit trees.' },
      { q: 'Are the doses per acre?', a: 'Yes. All doses are shown per acre and in bags, so they are easy to buy and apply.' },
    ],

    relatedServices: ['crop-planning', 'disease-help', 'expert-consultancy'],

    metaTitle: 'Crop Fertilizer Guide & Schedule | Kissan Mithar',
    metaDescription: 'Crop-wise fertilizer doses and schedules per acre, based on your soil, so you apply only what the field needs.',
  },

  'disease-help': {
    id: 'disease-help',
    slug: 'disease-help',
    title: 'Disease & Pest Help',
    titleTe: 'పంట తెగుళ్ల సహాయం',
    shortProposition: 'Find out what is attacking your crop, and what to do about it.',
    explanation:
      'Take a photo of the affected leaf, stem or fruit. The app suggests the likely disease or pest and how to control it, and an expert can confirm before you spray.',
    primaryCTA: 'Check my crop in the app',
    secondaryCTA: 'Talk to an expert',
    secondaryTarget: 'expert-consultancy',

    hero: photo('disease-help', 1, 'A leaf with brown disease spots'),
    gallery: [
      photo('disease-help', 2, 'A leaf with holes eaten by pests', 'Clear photos of the damage make diagnosis faster.'),
      photo('disease-help', 3, 'A farmer spraying a paddy field', 'Spray only what is needed, at the right time and dose.'),
    ],

    quickFacts: [
      { label: 'Start with', value: 'A photo of the crop' },
      { label: 'You get', value: 'Cause and treatment' },
      { label: 'Backed by', value: 'Expert review' },
    ],

    problemHeading: 'By the time damage is obvious, it is often late.',
    problems: [
      'Many diseases and nutrient problems look similar at first.',
      'Spraying the wrong chemical wastes money and harms the soil.',
      'Pink bollworm, stem borer and leaf spots can spread fast.',
      'Dealers may push broad-spectrum sprays that are not needed.',
    ],

    workflowSteps: [
      { title: 'Take photos', detail: 'Photograph the affected part in daylight, close up and from a little distance.' },
      { title: 'Get a likely cause', detail: 'The app suggests the most likely disease or pest, with similar-looking alternatives.' },
      { title: 'Confirm with an expert', detail: 'If you are unsure, send it to an expert to confirm.' },
      { title: 'Follow the treatment', detail: 'See organic and chemical options, the dose, and the safe time to spray.' },
    ],

    outputs: [
      'Likely disease or pest, with photos to compare',
      'Organic and chemical control options',
      'Dose and spraying instructions',
      'How to stop it spreading to the rest of the field',
      'Expert confirmation when needed',
    ],

    targetAudience: [
      'Cotton, paddy, chilli and vegetable farmers',
      'Orchard farmers dealing with fruit drop or leaf problems',
      'Anyone who has noticed spots, holes, wilting or curling',
    ],

    timing: 'As soon as you see spots, holes, yellowing, curling or insects. Also during weekly field walks in high-risk weeks.',

    example: {
      name: 'Suresh',
      place: 'Cotton, 5 acres, Gadwal',
      problem: 'He found damaged bolls and was not sure whether it was pink bollworm or something else.',
      action: 'He photographed opened bolls and sent them through the app.',
      assistance: 'An expert confirmed pink bollworm and recommended pheromone traps plus a targeted spray, instead of repeated broad sprays.',
      result: 'Damage stopped spreading and he saved most of the crop.',
    },

    provider: 'Photo-based identification in the app, confirmed by Kissan Mithar agronomists.',

    requirements: [
      'Clear photos of the affected plant parts',
      'Crop name and age',
      'Any sprays already used',
      'How much of the field is affected',
    ],

    trustElements: [
      'Experts confirm cases the app is unsure about',
      'Organic options are always shown first where they work',
      'Safety and waiting periods are listed for every chemical',
    ],

    faqs: [
      { q: 'How accurate is the photo check?', a: 'It is good for common problems, but it can be wrong. If the result is uncertain, ask an expert to confirm before you spray.' },
      { q: 'What makes a good photo?', a: 'Daylight, the affected part filling most of the frame, and one more photo of the whole plant.' },
      { q: 'Do you recommend organic treatments?', a: 'Yes, wherever they are effective. Chemical options are shown with the correct dose and safety period.' },
      { q: 'Can I get help in Telugu?', a: 'Yes. The app and the experts work in Telugu, Hindi and English.' },
    ],

    relatedServices: ['expert-consultancy', 'ai-farming-assistant', 'fertilizer-guide'],

    metaTitle: 'Crop Disease & Pest Help | Kissan Mithar',
    metaDescription: 'Photograph your crop to identify diseases and pests, then get organic and chemical treatment advice confirmed by experts.',
  },

  weather: {
    id: 'weather',
    slug: 'weather',
    title: 'Weather & Alerts',
    titleTe: 'వాతావరణ సమాచారం',
    shortProposition: 'Weather for your village, and what it means for your crop.',
    explanation:
      'See rain, wind and temperature forecasts for your village, not just your district. Get alerts before heavy rain or heat, and advice on when to spray, irrigate or harvest.',
    primaryCTA: 'Turn on alerts in the app',

    hero: photo('weather', 1, 'Dark storm clouds over a green crop field'),
    gallery: [
      photo('weather', 2, 'A flooded paddy field under a cloudy sky', 'Know when heavy rain is coming, and drain fields in time.'),
      photo('weather', 3, 'Rain falling on young rice plants', 'Avoid spraying when rain will wash it off.'),
    ],

    quickFacts: [
      { label: 'Forecast for', value: 'Your village' },
      { label: 'Alerts', value: 'Rain, wind, heat' },
      { label: 'Advice', value: 'Spray & irrigation timing' },
    ],

    problemHeading: 'A day of rain at the wrong time can waste a week of work.',
    problems: [
      'Pesticide washed off by rain the same evening.',
      'Harvested crop left out in an unexpected shower.',
      'District forecasts that miss what happens in your village.',
      'Heat waves that stress the crop when irrigation is late.',
    ],

    workflowSteps: [
      { title: 'Set your location', detail: 'Choose your village or let the app use your phone location.' },
      { title: 'Check the forecast', detail: 'See the next 7 days: rain, temperature, humidity and wind.' },
      { title: 'Get alerts', detail: 'Receive a notification before heavy rain, strong wind or extreme heat.' },
      { title: 'Plan field work', detail: 'See advice on whether today is a good day to spray, irrigate or harvest.' },
    ],

    outputs: [
      '7-day village-level forecast',
      'Heavy rain, wind and heat alerts',
      'Good and bad days for spraying',
      'Irrigation suggestions',
      'Advice for sowing and harvest timing',
    ],

    targetAudience: [
      'All farmers, especially during sowing and harvest',
      'Farmers who spray pesticides or fertilizer',
      'Farmers drying harvested produce in the open',
    ],

    timing: 'Every day during the season, and especially before spraying, sowing or harvesting.',

    example: {
      name: 'Lakshmi',
      place: 'Chilli, 2 acres, Khammam',
      problem: 'Her harvested chillies were drying in the yard when clouds started building up.',
      action: 'She had village alerts turned on in the app.',
      assistance: 'An alert warned of heavy rain within a few hours.',
      result: 'She covered and moved the chillies in time and avoided losing quality and price.',
    },

    provider: 'Forecasts from weather data providers, with crop advice from Kissan Mithar agronomists.',

    requirements: [
      'Your village or phone location',
      'Notifications turned on in the app',
      'The crop you are growing, for crop-specific advice',
    ],

    trustElements: [
      'Forecasts are updated several times a day',
      'Advice is tailored to your crop and its stage',
    ],

    faqs: [
      { q: 'How accurate is the forecast?', a: 'Forecasts are most reliable for the next two to three days. Always check again before spraying or harvesting.' },
      { q: 'Will I get alerts if the app is closed?', a: 'Yes, as long as notifications are allowed for Kissan Mithar on your phone.' },
      { q: 'Does it cost extra?', a: 'Weather and alerts are part of the app.' },
    ],

    relatedServices: ['crop-planning', 'disease-help', 'farm-labour'],

    metaTitle: 'Village Weather Forecast & Farm Alerts | Kissan Mithar',
    metaDescription: 'Village-level weather forecasts, rain and heat alerts, and advice on the best days to spray, irrigate and harvest.',
  },

  'farm-labour': {
    id: 'farm-labour',
    slug: 'farm-labour',
    title: 'Farm Labour Hub',
    titleTe: 'వ్యవసాయ కూలీలు',
    shortProposition: 'Find a labour crew when the work cannot wait.',
    explanation:
      'Book verified labour groups for transplanting, weeding, picking and harvest. Agree the work and the rate in advance, and see when the crew will arrive.',
    primaryCTA: 'Find a crew in the app',
    secondaryCTA: 'Call the helpline',
    secondaryTarget: 'call',

    hero: photo('farm-labour', 1, 'A crew transplanting rice seedlings in a flooded field'),
    gallery: [
      photo('farm-labour', 2, 'A woman harvesting rice by hand', 'Book crews for harvest before the peak week.'),
      photo('farm-labour', 3, 'Women working together in a green field', 'Groups are verified, with a group leader you can call.'),
    ],

    quickFacts: [
      { label: 'For', value: 'Sowing to harvest' },
      { label: 'Rates', value: 'Agreed before work' },
      { label: 'Crews', value: 'Verified groups' },
    ],

    problemHeading: 'In peak season, finding workers is the hardest job on the farm.',
    problems: [
      'Everyone needs labour in the same two weeks.',
      'Crews that agree to come and then do not turn up.',
      'Rates that change on the day of work.',
      'Delays at transplanting or harvest that reduce yield.',
    ],

    workflowSteps: [
      { title: 'Post the job', detail: 'Work type, acreage, dates, and how many people you need.' },
      { title: 'See available crews', detail: 'Verified groups near you, with their rates and past ratings.' },
      { title: 'Confirm the booking', detail: 'Agree the date, rate and work before anyone arrives.' },
      { title: 'Rate the crew', detail: 'After the work, rate the group so others know who to trust.' },
    ],

    outputs: [
      'Verified labour groups near your village',
      'Rates agreed before work starts',
      'Contact for the group leader',
      'Booking reminders for both sides',
      'Ratings from other farmers',
    ],

    targetAudience: [
      'Paddy farmers at transplanting and harvest',
      'Cotton and chilli farmers at picking time',
      'Orchard owners needing pruning or harvest help',
      'Labour groups looking for steady work',
    ],

    timing: 'One to two weeks before transplanting, weeding or harvest. Earlier for the peak weeks of the season.',

    example: {
      name: 'Prakash',
      place: 'Paddy, 6 acres, Mahabubnagar',
      problem: 'His nursery was ready but local workers were already booked by bigger farms.',
      action: 'He posted the transplanting job in the app ten days ahead.',
      assistance: 'A verified group of twelve from a nearby village accepted at an agreed per-acre rate.',
      result: 'Transplanting finished on time, before the seedlings got too old.',
    },

    provider: 'Verified labour groups registered on Kissan Mithar.',

    requirements: [
      'Type of work and acreage',
      'Dates you need the crew',
      'Village location',
      'Rate you are offering, or ask for quotes',
    ],

    trustElements: [
      'Group leaders are verified with ID',
      'Ratings come only from farmers who booked the group',
      'Rates are visible before you confirm',
    ],

    faqs: [
      { q: 'How are groups verified?', a: 'Group leaders register with ID and a phone number, and groups are rated after each job.' },
      { q: 'How do I pay?', a: 'You pay the group directly at the agreed rate, as you normally would.' },
      { q: 'Can I book for several days?', a: 'Yes. Add the start and end date when you post the job.' },
      { q: 'I am a labour group. Can I join?', a: 'Yes. Register in the app as a labour group to receive job requests near you.' },
    ],

    relatedServices: ['farm-machinery', 'weather', 'crop-planning'],

    metaTitle: 'Book Farm Labour Crews | Kissan Mithar',
    metaDescription: 'Book verified farm labour groups for transplanting, weeding and harvest, with rates agreed before work starts.',
  },

  'farm-machinery': {
    id: 'farm-machinery',
    slug: 'farm-machinery',
    title: 'Farm Machinery',
    titleTe: 'వ్యవసాయ యంత్రాలు',
    shortProposition: 'Rent a tractor or harvester nearby, at a fair rate.',
    explanation:
      'Find tractors, rotavators, seed drills, harvesters and spray drones available near your village. See the rate per acre or per hour before you book.',
    primaryCTA: 'Find machines in the app',
    secondaryCTA: 'Call the helpline',
    secondaryTarget: 'call',

    hero: photo('farm-machinery', 1, 'A red tractor in a dry field'),
    gallery: [
      photo('farm-machinery', 2, 'A tractor puddling a flooded paddy field', 'Puddling, ploughing and rotavator work by the acre.'),
      photo('farm-machinery', 3, 'A combine harvester working in a field', 'Book harvesters early for the peak harvest weeks.'),
    ],

    quickFacts: [
      { label: 'Machines', value: 'Tractors to drones' },
      { label: 'Rates', value: 'Shown before booking' },
      { label: 'Also', value: 'List your own machine' },
    ],

    problemHeading: 'Buying a machine you use 20 days a year rarely makes sense.',
    problems: [
      'Harvesters arriving late when the crop is ready.',
      'Rates that change depending on who you know.',
      'No easy way to find spray drones or seed drills locally.',
      'Machines lying idle for owners who could rent them out.',
    ],

    workflowSteps: [
      { title: 'Choose the machine', detail: 'Tractor, rotavator, seed drill, harvester, sprayer or drone.' },
      { title: 'See what is nearby', detail: 'Owners and operators near your village, with rates and ratings.' },
      { title: 'Book a slot', detail: 'Pick the date and acreage. The owner confirms.' },
      { title: 'Get the work done', detail: 'Pay the owner after the work at the agreed rate, then rate the service.' },
    ],

    outputs: [
      'Machines available near your village',
      'Rate per acre or per hour before booking',
      'Operator included with most machines',
      'Booking confirmation and reminders',
      'Ratings from other farmers',
    ],

    targetAudience: [
      'Small and medium farmers who do not own machines',
      'Paddy and maize farmers at harvest',
      'Farmers trying drone spraying',
      'Machine owners who want more bookings',
    ],

    timing: 'Before land preparation and before harvest. Harvesters get booked out quickly in peak weeks.',

    example: {
      name: 'Mahesh',
      place: 'Paddy, 8 acres, Narayanpet',
      problem: 'His paddy was ready, but the local harvester operator was busy for the next ten days.',
      action: 'He searched for combine harvesters within 20 km in the app.',
      assistance: 'An owner from the next mandal had a free slot and confirmed at the local per-acre rate.',
      result: 'The crop was harvested on time, before the grain started shattering.',
    },

    provider: 'Machine owners and operators registered on Kissan Mithar.',

    requirements: [
      'Type of machine and the work',
      'Acreage',
      'Preferred date',
      'Field access details for the operator',
    ],

    trustElements: [
      'Owners are verified before listing',
      'Rates are visible before you confirm',
      'Ratings come only from farmers who booked',
    ],

    faqs: [
      { q: 'Does the rate include an operator?', a: 'For most machines, yes. The listing shows whether an operator and fuel are included.' },
      { q: 'Can I list my own tractor?', a: 'Yes. Register as a machine owner in the app and set your own rates and service area.' },
      { q: 'Are spray drones available?', a: 'In some districts, yes. Availability depends on operators near you.' },
    ],

    relatedServices: ['farm-labour', 'crop-planning', 'weather'],

    metaTitle: 'Rent Tractors, Harvesters & Drones | Kissan Mithar',
    metaDescription: 'Rent tractors, harvesters, seed drills and spray drones near your village, with rates shown before you book.',
  },

  'crop-connect': {
    id: 'crop-connect',
    slug: 'crop-connect',
    title: 'Agri Bazaar',
    titleTe: 'అగ్రి బజార్',
    shortProposition: 'Sell your produce directly to verified buyers.',
    explanation:
      'List your harvest with quantity, quality and price, and get offers from verified traders, processors and FPOs. Compare offers before you sell.',
    primaryCTA: 'Open Agri Bazaar',
    secondaryCTA: 'Call the helpline',
    secondaryTarget: 'call',

    hero: photo('crop-connect', 1, 'A trader sitting among stacked sacks of grain'),
    gallery: [
      photo('crop-connect', 2, 'A vendor next to a heap of fresh beans', 'Fresh produce and grain, listed by quantity and grade.'),
      photo('crop-connect', 3, 'Two men sifting soybeans beside grain sacks', 'Clean, graded produce gets better offers.'),
    ],

    quickFacts: [
      { label: 'Buyers', value: 'Verified traders & FPOs' },
      { label: 'You set', value: 'Quantity, grade, price' },
      { label: 'Compare', value: 'Several offers' },
    ],

    problemHeading: 'Growing the crop is half the work. Selling it well is the other half.',
    problems: [
      'Selling to the first trader who comes, at whatever price they offer.',
      'No idea what buyers in other markets are paying.',
      'Commission and deductions at every step.',
      'Delayed payments after the produce has left the farm.',
    ],

    workflowSteps: [
      { title: 'List your produce', detail: 'Crop, variety, quantity, grade and photos.' },
      { title: 'Set your price', detail: 'Enter the price you expect, or ask buyers to quote.' },
      { title: 'Compare offers', detail: 'See offers from verified buyers and talk to them in the app.' },
      { title: 'Close the deal', detail: 'Agree the price, pickup and payment terms before the produce leaves.' },
    ],

    outputs: [
      'Your produce visible to verified buyers',
      'Several offers to compare',
      'Direct contact with buyers',
      'Clear terms on price, pickup and payment',
    ],

    targetAudience: [
      'Farmers selling grain, pulses, cotton, chilli or vegetables',
      'FPOs selling collected produce',
      'Traders and processors looking for direct supply',
    ],

    timing: 'A week or two before harvest, so buyers can plan pickup, and any time you have stock to sell.',

    example: {
      name: 'Anjali',
      place: 'Turmeric, Nizamabad',
      problem: 'Local traders were offering a low price for her dried turmeric.',
      action: 'She listed it on Agri Bazaar with photos and the grade.',
      assistance: 'Three verified buyers made offers, including one processor.',
      result: 'She sold to the processor at a better price with pickup from her village.',
    },

    provider: 'Kissan Mithar marketplace, with buyers verified before they can make offers.',

    requirements: [
      'Crop and variety',
      'Quantity and grade',
      'Clear photos of the produce',
      'Where the produce can be picked up',
    ],

    trustElements: [
      'Buyers are verified before they can make offers',
      'No middleman between you and the buyer',
      'You decide whether to accept an offer',
    ],

    faqs: [
      { q: 'Do I have to accept an offer?', a: 'No. You choose which offer to accept, or none.' },
      { q: 'Who arranges transport?', a: 'This is agreed with the buyer. Many buyers pick up from the village.' },
      { q: 'Can FPOs sell here?', a: 'Yes. FPOs can list pooled produce from their members.' },
    ],

    relatedServices: ['crop-planning', 'farm-labour', 'farm-machinery'],

    metaTitle: 'Agri Bazaar: Sell Directly to Buyers | Kissan Mithar',
    metaDescription: 'List your harvest and get offers from verified traders, processors and FPOs. Compare offers and sell without a middleman.',
  },

  'govt-schemes': {
    id: 'govt-schemes',
    slug: 'govt-schemes',
    title: 'Government Schemes & Subsidies',
    titleTe: 'ప్రభుత్వ పథకాలు & సబ్సిడీలు',
    shortProposition: 'Find the schemes you qualify for, and apply without running around.',
    explanation:
      'Central and state governments support farmers with subsidies for new orchards, drip irrigation, crop insurance and more. We help you find the schemes that fit your farm, prepare the documents, and apply through the official channel.',
    primaryCTA: 'Check my schemes in the app',
    secondaryCTA: 'Call the helpline',
    secondaryTarget: 'call',

    hero: photo('crop-planning', 2, 'Green paddy fields divided by bunds'),
    gallery: [
      photo('crop-planning', 3, 'A farmer working a field with a hoe', 'Small and marginal farmers often qualify for higher subsidy rates.'),
      photo('expert-consultancy', 3, 'A farmer smiling while standing in a green field', 'We explain each step in your language.'),
    ],

    quickFacts: [
      { label: 'Covers', value: 'Orchards, drip, insurance' },
      { label: 'You get', value: 'Eligibility & document help' },
      { label: 'Our fee', value: 'Free for farmers' },
    ],

    problemHeading: 'Many farmers miss out on support they are entitled to.',
    problems: [
      'Not knowing which schemes exist, or which ones apply to your farm.',
      'Applications rejected because of a missing or wrong document.',
      'Repeated trips to offices without knowing what to bring.',
      'Middlemen charging a fee for something that is free.',
    ],

    workflowSteps: [
      { title: 'Add your farm', detail: 'Land size, crops, water source and whether you plan an orchard or drip system.' },
      { title: 'See matching schemes', detail: 'A short list of central and state schemes that fit your farm, with what each one supports.' },
      { title: 'Get the document checklist', detail: 'Exactly which papers you need, such as land records, Aadhaar and bank details.' },
      { title: 'Apply through the official channel', detail: 'We guide you through the government portal or office application, step by step.' },
      { title: 'Track and follow up', detail: 'Reminders for inspections and next steps until the department decides.' },
    ],

    outputs: [
      'A list of schemes that fit your farm',
      'What each scheme supports and who decides',
      'A document checklist in your language',
      'Step-by-step application guidance',
      'Reminders for inspections and follow-ups',
    ],

    targetAudience: [
      'Farmers planting a new orchard (MIDH area expansion)',
      'Farmers installing drip or sprinkler irrigation (PMKSY – Per Drop More Crop)',
      'Farmers who want crop insurance (PMFBY)',
      'Small and marginal farmers',
      'FPOs applying for group support',
    ],

    timing: 'Before you buy saplings or a drip system — most subsidies must be approved before you spend. Also at the start of each season for crop insurance.',

    example: {
      name: 'Srinivas',
      place: 'Sweet orange, 4 acres, Nalgonda',
      problem: 'He wanted to install drip irrigation in his new orchard but did not know a subsidy was available.',
      action: 'He added his farm and orchard plan in the app.',
      assistance: 'The app matched him to the state micro-irrigation scheme under PMKSY and gave him the document checklist and the steps to apply before buying.',
      result: 'He applied through the official channel before installing, instead of paying the full cost himself.',
    },

    provider: 'Kissan Mithar support team, using publicly available scheme guidelines. Approvals and amounts are decided by government departments.',

    requirements: [
      'Land records (pattadar passbook or equivalent)',
      'Aadhaar card',
      'Bank account linked to Aadhaar',
      'Details of the crop, orchard or irrigation you plan',
      'Quotations, if the scheme asks for them',
    ],

    trustElements: [
      'Kissan Mithar is not a government body and does not approve subsidies',
      'We never charge farmers for scheme guidance',
      'Applications go through official government channels only',
    ],

    faqs: [
      { q: 'Do you guarantee I will get the subsidy?', a: 'No. The government department checks eligibility and decides. We help you apply correctly so your application is not rejected for avoidable reasons.' },
      { q: 'Do I pay Kissan Mithar for this?', a: 'No. Scheme guidance is free for farmers. Be careful of anyone who asks for money to get you a subsidy.' },
      { q: 'Which schemes do you cover?', a: 'Major central schemes such as MIDH, PMKSY – Per Drop More Crop, PMFBY crop insurance, PM-KISAN and the Soil Health Card scheme, plus state horticulture and agriculture department schemes in Telangana and Andhra Pradesh.' },
      { q: 'Should I buy saplings or drip equipment first?', a: 'Usually not. Many subsidies need approval before you buy. Check the scheme rules with us first.' },
    ],

    relatedServices: ['crop-planning', 'expert-consultancy', 'fertilizer-guide'],

    metaTitle: 'Government Schemes & Subsidies for Farmers | Kissan Mithar',
    metaDescription: 'Find government schemes and subsidies for orchards, drip irrigation and crop insurance, get a document checklist, and apply through official channels — free for farmers.',
  },

  'ai-farming-assistant': {
    id: 'ai-farming-assistant',
    slug: 'ai-farming-assistant',
    title: 'KM 360 AI Assistant',
    titleTe: 'KM 360 AI సహాయకుడు',
    shortProposition: 'Ask any farming question, any time, in your language.',
    explanation:
      'Type or speak your question in Telugu, Hindi or English and get an answer in seconds. For anything serious, the assistant points you to a human expert.',
    primaryCTA: 'Ask in the app',
    secondaryCTA: 'Talk to an expert',
    secondaryTarget: 'expert-consultancy',

    hero: photo('ai-farming-assistant', 1, 'Hands holding a phone showing a field map, next to crops'),
    gallery: [
      photo('ai-farming-assistant', 2, 'A man looking at his phone in a mustard field', 'Answers in the field, without waiting for a call back.'),
      photo('ai-farming-assistant', 3, 'A phone taking a photo of a crop field', 'Add a photo to your question for better answers.'),
    ],

    quickFacts: [
      { label: 'Ask by', value: 'Voice or text' },
      { label: 'Available', value: 'Any time' },
      { label: 'Languages', value: LANGUAGES },
    ],

    problemHeading: 'Small questions come up every day. Experts are not always free.',
    problems: [
      'A quick doubt about a dose, a spray or a variety, late in the evening.',
      'Search results in English that do not fit your crop or region.',
      'Not wanting to wait for an expert call for a simple question.',
    ],

    workflowSteps: [
      { title: 'Ask your question', detail: 'Speak or type in Telugu, Hindi or English. Add a photo if it helps.' },
      { title: 'Get an answer', detail: 'Clear, short advice that takes your crop and location into account.' },
      { title: 'Ask follow-ups', detail: 'Keep the conversation going until it makes sense.' },
      { title: 'Escalate if needed', detail: 'For serious problems, book an expert from the same chat.' },
    ],

    outputs: [
      'Answers in seconds, at any time',
      'Voice input for those who prefer not to type',
      'Advice that uses your crop and location',
      'One tap to reach a human expert',
    ],

    targetAudience: [
      'Every farmer with a smartphone',
      'Farmers more comfortable speaking than typing',
      'Young farmers who want quick answers',
    ],

    timing: 'Whenever a question comes up: in the field, in the evening, or before visiting the dealer.',

    example: {
      name: 'Ravi',
      place: 'Maize, Karimnagar',
      problem: 'He wanted to know whether he could mix a weedicide with a fertilizer spray.',
      action: 'He asked the assistant by voice in Telugu.',
      assistance: 'The assistant explained that the two should not be mixed and why, and suggested spacing the sprays.',
      result: 'He avoided crop damage and a wasted spray.',
    },

    provider: 'KM 360 AI assistant, trained on agricultural guidance and backed by human experts.',

    requirements: [
      'The Kissan Mithar app',
      'An internet connection',
      'Your crop and village, for better answers',
    ],

    trustElements: [
      'Serious problems are handed to human experts',
      'The assistant says when it is not sure',
      'Your questions are kept private',
    ],

    faqs: [
      { q: 'Can I ask by voice?', a: 'Yes. Tap the microphone and speak in Telugu, Hindi or English.' },
      { q: 'Is the answer always right?', a: 'Not always. For decisions that could cost money or the crop, confirm with an expert. The assistant will suggest this for serious cases.' },
      { q: 'Does it need internet?', a: 'Yes, a mobile data connection is needed.' },
    ],

    relatedServices: ['expert-consultancy', 'disease-help', 'weather'],

    metaTitle: 'KM 360 AI Assistant in Telugu & Hindi | Kissan Mithar',
    metaDescription: 'Ask farming questions by voice or text in Telugu, Hindi or English and get answers any time, with expert backup.',
  },
};

/** The translatable part of a service page. Image text is listed in display order:
 *  hero first, then the gallery photos. */
export type ServiceText = Omit<
  ServiceContent,
  'id' | 'slug' | 'secondaryTarget' | 'relatedServices' | 'hero' | 'gallery'
> & {
  imageText: { alt: string; caption?: string }[];
};

/** Apply a translation on top of the English content; untranslated fields stay English. */
export function localizeService(base: ServiceContent, tr?: DeepPartial<ServiceText>): ServiceContent {
  if (!tr) return base;
  const { imageText, ...text } = tr;
  const merged = mergeMessages(base, text) as ServiceContent;
  const images = [base.hero, ...base.gallery].map((img, i) => {
    const t = imageText?.[i];
    return t ? { ...img, alt: t.alt ?? img.alt, caption: t.caption ?? img.caption } : img;
  });
  const [hero, ...gallery] = images;
  return { ...merged, hero, gallery };
}
