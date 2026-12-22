// Clerk's UI loads from Clerk's CDN, so we cannot rely on it resolving our CSS variables.
// Literal values are used, each named after its token in src/styles/tokens.css.
export const clerkAppearance = {
  variables: {
    colorPrimary: '#0D0B0E', // --black
    colorBackground: '#E9EAE8', // --bone
    colorText: '#0D0B0E', // --black (ink)
    colorInputBackground: '#FFFFFF', // --white
    colorInputText: '#0D0B0E', // --black (ink)
    borderRadius: '2px',
    fontFamily: '"Archivo Variable", "Archivo", "Arial Narrow", Arial, sans-serif',
  },
}
