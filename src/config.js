// Build-time switches. Secondary panels are hidden in the contest demo; set
// VITE_SHOW_EXTRAS=true to show them again (they live in src/extras).
export const showExtras = import.meta.env?.VITE_SHOW_EXTRAS === 'true';
