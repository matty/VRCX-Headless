/** The rank colour the person set, pulled towards the text colour: a pale one is unreadable on a light page. */
export function readableNameStyle(colour) {
    return colour ? { color: `color-mix(in srgb, ${colour} 45%, var(--foreground))` } : undefined;
}
