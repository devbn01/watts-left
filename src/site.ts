// Who runs this copy of Watt's Left, for the Privacy and Terms pages. Set VITE_OPERATOR_NAME and VITE_CONTACT
// (an email address or a web address) in Netlify's environment settings; the pages fall back to plain wording.
// VITE_SUPPORT_URL (a Buy Me a Coffee page) adds a "Support Watt's Left" link; without it there's none.
export const SITE = {
  operator: import.meta.env.VITE_OPERATOR_NAME?.trim() || '',
  contact: import.meta.env.VITE_CONTACT?.trim() || '',
  support: import.meta.env.VITE_SUPPORT_URL?.trim() || '',
  updated: '6 November 2026',
};

export const operatorName = () => SITE.operator || 'the person who runs this site';
