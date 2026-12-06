/**
 * Company and contact details shown across the public website.
 *
 * Indian law (Companies Act 2013, s.12(3)(c); IT Rules 2021; Consumer Protection
 * (E-Commerce) Rules 2020) expects the website to show the company's name, CIN,
 * registered office, phone, email and a grievance officer. Fill in `cin`,
 * `incorporationDate` and `registeredOffice` once the MCA approves incorporation;
 * the footer, About page and legal pages pick them up automatically.
 */
export const COMPANY = {
  brand: 'Kissan Mithar',
  legalName: 'Kissan Mithar Private Limited',

  /** Corporate Identification Number from the MCA certificate. Leave empty until issued. */
  cin: '',
  /** e.g. '2026-01-15'. Leave empty until the certificate of incorporation is issued. */
  incorporationDate: '',
  /** Full registered office address from the MCA filing. */
  registeredOffice: 'Gadwal, Telangana, India',

  founder: 'Ranjith',
  founderTitle: 'Founder & CEO',

  helplineTel: '+919392699963',
  helplineDisplay: '+91 93926 99963',
  supportEmail: 'support@kissanmithar.com',
  supportHours: 'Monday – Saturday, 9:00 AM – 7:00 PM IST',

  /** Grievance Officer (IT Rules 2021 r.3(2), DPDP Act 2023, E-Commerce Rules 2020). */
  grievanceOfficer: {
    name: 'Ranjith',
    email: 'support@kissanmithar.com',
    phoneDisplay: '+91 93926 99963',
  },

  website: 'https://kissanmithar.com',

  /** Android app download. Switch to the Play Store URL once the listing is live. */
  appDownloadUrl: 'https://drive.google.com/uc?export=download&id=14oWY_oUXr10GmxHMWOVNNNSXOajpIxRl',

  /** Date shown as "Last updated" on the Privacy Policy and Terms. */
  legalLastUpdated: '2026-12-01',
};

export const isIncorporated = () => COMPANY.cin.trim().length > 0;
