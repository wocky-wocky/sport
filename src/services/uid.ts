/** Працює і без захищеного контексту (http у локальній мережі), на відміну від randomUUID. */
export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')
