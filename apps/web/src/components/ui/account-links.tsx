import { currentUser } from '@/server/auth'
import { accountsEnabled } from '@/server/config'
import { SignOutButton } from './sign-out-button'

/** Links in the page header. Without accounts on this server, there is nothing to sign in to. */
export async function AccountLinks({ here }: { here?: 'designs' }) {
  const user = await currentUser()
  return (
    <>
      {here !== 'designs' && <a href="/designs" className="button button-plain">Your designs</a>}
      {accountsEnabled() && (user && !user.isGuest ? <SignOutButton /> : <a href="/sign-in" className="button button-plain">Sign in</a>)}
    </>
  )
}
