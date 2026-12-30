// Simple outlines of the social marks used in the footer.
const PATHS: Record<string, React.ReactNode> = {
  facebook: <><circle cx="12" cy="12" r="12" fill="currentColor" /><path d="M13.3 20v-7h2.4l.4-2.8h-2.8V8.5c0-.8.3-1.4 1.4-1.4h1.5V4.600c-.3 0-1.100-.1-2.100-.1-2.200 0-3.600 1.300-3.600 3.700v2H8V13h2.500v7z" fill="var(--footer)" /></>,
  instagram: <><rect x="1.500" y="1.500" width="21" height="21" rx="6" fill="none" stroke="currentColor" strokeWidth="2.600" /><circle cx="12" cy="12" r="4.800" fill="none" stroke="currentColor" strokeWidth="2.600" /><circle cx="18" cy="6" r="1.500" fill="currentColor" /></>,
  linkedin: <><rect width="24" height="24" rx="2" fill="currentColor" /><path d="M4 9.500h3.200V20H4zM5.600 4.300a1.900 1.900 0 1 1 0 3.800 1.900 1.900 0 0 1 0-3.800zM9.400 9.500h3.100v1.400c.5-.9 1.600-1.700 3.200-1.700 3.400 0 4 2.200 4 5V20h-3.200v-5.100c0-1.300 0-2.900-1.800-2.900s-2.100 1.400-2.100 2.800V20H9.400z" fill="var(--footer)" /></>,
  whatsapp: <><path d="M12 2.500a9.500 9.500 0 0 0-8.200 14.300L2.500 21.500l4.800-1.300A9.500 9.500 0 1 0 12 2.500z" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M8.700 7.200c-.6 0-1.500.8-1.500 2.100 0 2.900 4.200 7 7.100 7 1.500 0 2.400-1 2.400-1.700 0-.4-.1-.5-.4-.7l-1.800-.9c-.3-.1-.5-.1-.7.2l-.7.9c-1.300-.4-2.700-1.700-3.300-3l.7-.9c.1-.2.1-.4 0-.6l-.8-1.900c-.2-.4-.5-.5-1-.5z" fill="currentColor" /></>,
  twitter: <path d="M23.600 4.900a9.600 9.600 0 0 1-2.800.8 4.800 4.800 0 0 0 2.100-2.700 9.600 9.600 0 0 1-3 1.200 4.800 4.800 0 0 0-8.200 4.400A13.600 13.600 0 0 1 1.800 3.600a4.800 4.800 0 0 0 1.500 6.400 4.800 4.800 0 0 1-2.200-.6 4.800 4.800 0 0 0 3.800 4.700 4.800 4.800 0 0 1-2.100.1 4.800 4.800 0 0 0 4.400 3.300A9.600 9.600 0 0 1 .1 19.500a13.600 13.600 0 0 0 20.900-12z" fill="currentColor" />,
};
export const SocialIcon = ({ name }: { name: string }) => <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">{PATHS[name]}</svg>;

const LINES: Record<string, React.ReactNode> = {
  phone: <path d="M15 5a5 5 0 0 1 4 4M15 1a9 9 0 0 1 8 8M22 16.900v3a2 2 0 0 1-2.200 2 19.800 19.800 0 0 1-8.600-3.100 19.500 19.500 0 0 1-6-6A19.800 19.800 0 0 1 2.100 4.200 2 2 0 0 1 4.100 2h3a2 2 0 0 1 2 1.700c.1 1 .4 1.900.7 2.800a2 2 0 0 1-.5 2.100L8.100 9.900a16 16 0 0 0 6 6l1.300-1.300a2 2 0 0 1 2.100-.4c.9.3 1.800.6 2.800.7a2 2 0 0 1 1.700 2z" />,
  pin: <><path d="M20 10c0 6-8 12.500-8 12.500S4 16 4 10a8 8 0 0 1 16 0z" /><circle cx="12" cy="10" r="2.800" /></>,
  clock: <><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></>,
};
export const LineIcon = ({ name }: { name: string }) => <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.400"
  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{LINES[name]}</svg>;
