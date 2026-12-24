export type Greeting = { readonly name: string; readonly polite: boolean }

export const greet = ({ name, polite }: Greeting): string => {
  const opening = polite ? 'Good morning' : 'Hi'
  return `${opening}, dear ${name}!`
}

export const greetAll = (names: ReadonlyArray<string>): ReadonlyArray<string> => names.map(name => greet({ name, polite: false }))
