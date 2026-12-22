// The regulars' link a visitor is signing up with (01 §3.58). redirect_url already brings them back to it; this is
// the fallback for when they switch between sign-up and sign-in inside Clerk's form, which drops the redirect.
const KEY = 'teion:join-code'

export const joinPath = (code) => `/join/${encodeURIComponent(code)}`

export const rememberJoin = (code) => sessionStorage.setItem(KEY, code)

export const forgetJoin = () => sessionStorage.removeItem(KEY)

export function rememberedJoinPath() {
  const code = sessionStorage.getItem(KEY)
  return code ? joinPath(code) : null
}

// Where sign-in and sign-up go next: what the address says, else the link they came from, else home (safeRedirect)
export const redirectFrom = (params) => params.get('redirect_url') ?? rememberedJoinPath()
