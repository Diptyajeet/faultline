'use client'
import { authClient } from '@/lib/auth-client'

export function SignOutButton() {
  const signOut = async (): Promise<void> => {
    await authClient.signOut()
    location.href = '/'
  }
  return <button type="button" className="button button-plain" onClick={() => void signOut()}>Sign out</button>
}
