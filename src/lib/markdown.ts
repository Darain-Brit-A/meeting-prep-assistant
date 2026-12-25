/** Text from imports and from the model must not become links, images or HTML in a downloaded .md file. */
export const inertMarkdown = (text: string) => text.replace(/[\\`[\]<>]/g, '\\$&');
