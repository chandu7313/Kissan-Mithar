// Privacy Policy and Terms of Use. English is the governing text (see the note shown
// on the page in other languages). Have a lawyer review before launch.
import { COMPANY } from '../config/company';

export interface LegalSection {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  /** Paragraphs shown after the bullet list. */
  after?: string[];
}

export interface LegalDoc {
  title: string;
  intro: string;
  sections: LegalSection[];
}

const G = COMPANY.grievanceOfficer;

const grievanceSection: LegalSection = {
  heading: 'Grievance Officer',
  paragraphs: [
    `If you have a complaint or concern about your data, our services or anything on the platform, contact our Grievance Officer: ${G.name}, ${COMPANY.legalName}, ${COMPANY.registeredOffice}. Email: ${G.email}. Phone: ${G.phoneDisplay} (${COMPANY.supportHours}).`,
    'We acknowledge complaints within 24 hours and aim to resolve them within 15 days. If you are not satisfied with our response on a personal-data matter, you may approach the Data Protection Board of India.',
  ],
};

export const PRIVACY_POLICY: LegalDoc = {
  title: 'Privacy Policy',
  intro: `This policy explains what personal data ${COMPANY.legalName} ("Kissan Mithar", "we", "us") collects when you use the Kissan Mithar website, Android app and Agri Bazaar, why we collect it, who we share it with, and the rights you have under the Digital Personal Data Protection Act, 2023.`,
  sections: [
    {
      heading: '1. Information we collect',
      paragraphs: ['Information you give us:'],
      bullets: [
        'Name, mobile number and preferred language.',
        'Village, mandal, district and state.',
        'Farm details: land size, soil type or soil test results, water source, crops grown and sowing dates.',
        'Photos of your land, crops, pests or produce, and voice notes you record.',
        'Questions you ask our experts or the AI assistant, and the advice given.',
        'Agri Bazaar requests and listings: product, variety, quantity, price, location and photos.',
        'Labour and machinery bookings: work type, dates, acreage and location.',
        'Partnership enquiries: organisation name, contact person, official email, phone and any documents you upload.',
      ],
    },
    {
      heading: 'Information collected automatically',
      bullets: [
        'GPS location, only when you grant foreground permission, to identify your village/mandal/district, show local weather, map your farm, and tag crop listings.',
        'Basic session metadata needed to run and secure the service: platform (Android/iOS/Web), HTTP User-Agent, IP address, and optional device label stored on login/OTP verification.',
        'We do not integrate third-party crash reporting SDKs or behavioral analytics/advertising SDKs in the mobile app.',
        'On the website, your language choice is saved in your browser so the site opens in your language next time. We do not use advertising cookies.',
      ],
    },
    {
      heading: '2. Why we use your information',
      bullets: [
        'To provide the services you ask for: crop and orchard plans, fertilizer schedules, disease checks, weather alerts, expert consultations, labour and machinery bookings, and Agri Bazaar sourcing.',
        'To connect you with the expert, labour group, machine owner or buyer you choose.',
        'To send you service messages such as login codes, alerts, reminders and booking updates.',
        'To verify experts, providers and buyers, and to prevent fraud and misuse.',
        'To answer your questions through the helpline and support.',
        'To improve our services using aggregated or anonymised information.',
        'To meet legal and regulatory requirements.',
      ],
    },
    {
      heading: '3. Your consent and choices',
      paragraphs: [
        'We process your personal data with your consent, or where the law otherwise allows it. You can withdraw consent at any time by contacting us; this does not affect processing already done. Some features, such as village weather or nearby services, may not work without location access.',
      ],
    },
    {
      heading: '4. Who we share information with',
      bullets: [
        'The agriculture expert you consult, so they can advise you.',
        'Labour groups, machine owners, buyers or sellers, only the details needed for a booking or deal you request. On Agri Bazaar, contact details are handled through our sourcing desk and are not published.',
        'Service providers that process data on our behalf: Amazon Web Services (API hosting, database, private S3 voice clip storage), Cloudinary (uploaded farm/crop photos and voice notes), Fast2SMS (mobile OTP SMS delivery), Google Maps & Geocoding (map tiles and reverse geocoding of village names), Open-Meteo (weather forecast by coordinates), and Google Gemini / Groq (transcribing farmer voice queries and generating KM 360 AI replies). Note: crop leaf photos in KM 360 are analyzed by our self-hosted KM 360 ML service and are not sent to Gemini/Groq.',
        'Government or law-enforcement authorities when the law requires it.',
      ],
      after: ['We do not sell your personal data, and we do not share it for advertising.'],
    },
    {
      heading: '5. Where your data is stored',
      paragraphs: [
        'Your data is stored on secure cloud servers operated by our service providers, such as Amazon Web Services. Some data may be stored or processed outside India (currently including Australia), as permitted under the Digital Personal Data Protection Act, 2023. We apply the same protections wherever it is stored.',
      ],
    },
    {
      heading: '6. How long we keep it & Account Deletion',
      paragraphs: [
        'We keep your data while your account is active. You can permanently delete your account inside the app (Profile → Settings → Delete Account) or via our public web deletion page at https://kissanmithar.com/delete-account after verifying your mobile number via OTP.',
        'Upon deletion, your profile, farm records, KM 360 conversations, personal voice greetings in S3 (which also auto-expire after 180 days of retention lifecycle), service requests, and active sessions are deleted. Redacted security audit records without personal identifiers are retained for up to 90 days for fraud/security integrity, and any settled commerce transaction records (if applicable) are held where required by Indian tax or accounting law.',
      ],
    },
    {
      heading: '7. How we protect it',
      paragraphs: [
        'We use encryption in transit, access controls and need-to-know access for our staff. No system is completely secure; if you notice anything suspicious, contact us immediately.',
      ],
    },
    {
      heading: '8. Your rights',
      bullets: [
        'Get a summary of the personal data we hold about you and how it is used.',
        'Ask us to correct, complete or update your data.',
        'Ask us to erase your data.',
        'Withdraw your consent.',
        'Nominate another person to exercise these rights if you are unable to.',
        'Raise a grievance with us, and then with the Data Protection Board of India.',
      ],
      after: [`To use any of these rights, email ${COMPANY.supportEmail} or call ${COMPANY.helplineDisplay}. We may need to confirm your identity first.`],
    },
    {
      heading: '9. Children',
      paragraphs: [
        'Our services are meant for people aged 18 and above. We do not knowingly collect personal data from children without verifiable consent from a parent or guardian.',
      ],
    },
    {
      heading: '10. Changes to this policy',
      paragraphs: [
        'We may update this policy from time to time. The date at the top shows when it last changed. We will tell you in the app about any significant change.',
      ],
    },
    grievanceSection,
  ],
};

export const TERMS_OF_USE: LegalDoc = {
  title: 'Terms of Use',
  intro: `These terms apply when you use the Kissan Mithar website, Android app and Agri Bazaar, operated by ${COMPANY.legalName}. By using our services you agree to these terms. If you do not agree, please do not use the services.`,
  sections: [
    {
      heading: '1. Who can use Kissan Mithar',
      bullets: [
        'You must be 18 or older and able to enter into a contract under Indian law.',
        'You must give accurate information and keep it up to date.',
        'You are responsible for activity on your account and for keeping your login code private.',
      ],
    },
    {
      heading: '2. Our services and pricing',
      paragraphs: [
        'Kissan Mithar provides crop and orchard planning, fertilizer guidance, disease and pest help, weather alerts, expert consultations, an AI farming assistant, labour and machinery booking, government scheme guidance and Agri Bazaar sourcing.',
        'Using Kissan Mithar is free for farmers. Labour groups and machine owners set their own rates, which you see before you book and pay directly to them. Agri Bazaar prices and terms are agreed between the parties before any produce is dispatched.',
      ],
    },
    {
      heading: '3. Advice is guidance, not a guarantee',
      bullets: [
        'Advice, plans, schedules and diagnoses are based on the information you provide and general agricultural practice. Farm results depend on weather, soil, pests, inputs and markets, which nobody can control. We do not guarantee any yield, income or outcome.',
        'Weather forecasts can be wrong, especially beyond two or three days.',
        'Answers from the AI assistant can be wrong. For decisions that could cost you money or your crop, confirm with an expert.',
        'Always read and follow the label on any pesticide or fertilizer, use protective equipment, and use only products approved for use in India.',
        'You are responsible for the final decisions on your farm.',
      ],
    },
    {
      heading: '4. Experts, labour groups and machine owners',
      paragraphs: [
        'Experts, labour groups and machine owners on the platform are independent. We verify them before they join, but they are responsible for their own work. Questions about the quality of work, timing or payment are between you and the provider; contact us and we will help resolve them.',
      ],
    },
    {
      heading: '5. Agri Bazaar',
      bullets: [
        'Listings and requests must be accurate, and you must have the right to sell what you list.',
        'Kissan Mithar coordinates sourcing, verification and delivery. Price, quantity, quality, pickup and payment terms are confirmed with both parties before produce leaves the farm.',
        'Banned or unapproved pesticides, seeds or other products that are illegal to sell in India may not be listed.',
        'We may remove listings or requests that break these terms.',
      ],
    },
    {
      heading: '6. Your content',
      paragraphs: [
        'You own the photos, voice notes and information you share. You allow us to use them to provide the services you request, and to use them in anonymised form to improve our services. You must not upload anything you do not have the right to share.',
      ],
    },
    {
      heading: '7. What you must not do',
      bullets: [
        'Give false information or pretend to be someone else.',
        'Misuse other users’ contact details, harass anyone or send spam.',
        'List illegal or unsafe products.',
        'Copy, scrape or interfere with the platform, or try to access it without permission.',
      ],
    },
    {
      heading: '8. Suspension',
      paragraphs: [
        'We may suspend or close an account that breaks these terms or the law, or that puts other users at risk. Where reasonable, we will tell you why.',
      ],
    },
    {
      heading: '9. Our content',
      paragraphs: [
        'The Kissan Mithar name, logo, app, website and content belong to us or our licensors. You may use them only to use our services.',
      ],
    },
    {
      heading: '10. Limitation of liability',
      paragraphs: [
        'To the extent the law allows, Kissan Mithar is not liable for indirect losses or for losses caused by weather, pests, market prices, or the acts of independent experts, providers, buyers or sellers. Nothing in these terms limits rights you have under the Consumer Protection Act, 2019 or other law that cannot be excluded.',
      ],
    },
    {
      heading: '11. Changes',
      paragraphs: [
        'We may change these terms or our services. The date at the top shows the latest version. Continuing to use the services after a change means you accept the new terms.',
      ],
    },
    {
      heading: '12. Governing law',
      paragraphs: [
        'These terms are governed by the laws of India. Courts in Telangana have jurisdiction over any dispute, subject to your rights to approach consumer forums.',
      ],
    },
    grievanceSection,
  ],
};
