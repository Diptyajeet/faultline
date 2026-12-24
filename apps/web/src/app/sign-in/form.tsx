'use client'
import { useState } from 'react'
import { authClient } from '@/lib/auth-client'

export function SignInForm({ github }: { github: boolean }) {
  const [isNew, setIsNew] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const [email, password, name] = ['email', 'password', 'name'].map((key) => String(data.get(key) ?? '').trim())
    setBusy(true)
    setProblem('')
    try {
      const { error } = isNew ? await authClient.signUp.email({ email, password, name }) : await authClient.signIn.email({ email, password })
      if (!error) return void (location.href = '/designs')
      setProblem(error.status === 429 ? 'Too many attempts. Please wait a moment.' : error.message ?? 'That did not work. Please try again.')
    } catch {
      setProblem('The server cannot be reached. Please check your connection.')
    }
    setBusy(false)
  }

  return (
    <>
      <h1 className="text-[32px] leading-tight">{isNew ? 'Create an account' : 'Sign in'}</h1>
      <p className="mt-1.5 mb-6 text-soft">Your designs move with you, including those you made on this device as a guest.</p>
      {github && (
        <>
          <button type="button" className="button h-10 w-full" onClick={() => void authClient.signIn.social({ provider: 'github', callbackURL: '/designs' })}>Continue with GitHub</button>
          <p className="caption my-4 text-center">or with your email</p>
        </>
      )}
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3.5">
        {isNew && <Field label="Name" hint="Others see this when you share a design." name="name" autoComplete="name" maxLength={40} />}
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <Field label="Password" hint={isNew ? 'At least 10 characters.' : undefined} name="password" type="password" autoComplete={isNew ? 'new-password' : 'current-password'} minLength={isNew ? 10 : undefined} />
        {problem && <p role="alert" className="text-failing">{problem}</p>}
        <button className="button button-strong mt-1 h-10" disabled={busy}>{busy ? 'One moment…' : isNew ? 'Create account' : 'Sign in'}</button>
      </form>
      <p className="mt-5 text-soft">{isNew ? 'You have an account?' : 'New here?'}{' '}
        <button type="button" className="text-ink underline underline-offset-2" onClick={() => {
          setIsNew(!isNew)
          setProblem('')
        }}>{isNew ? 'Sign in' : 'Create an account'}</button>
      </p>
    </>
  )
}

function Field({ label, hint, ...input }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex flex-col gap-1 text-[13px] text-soft">{label}
      <input required className="input h-10 text-[14px]" aria-description={hint} {...input} />
      {hint && <span className="caption">{hint}</span>}
    </label>
  )
}
