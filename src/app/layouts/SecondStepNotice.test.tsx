import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it } from 'vitest'
import { renderRoutes, signedInState } from '@/test/render'
import { SecondStepNotice } from './SecondStepNotice'

const open = (step: 'off' | 'done') => renderRoutes([{ path: '/yonetim', element: <SecondStepNotice /> }], { path: '/yonetim', authState: signedInState(['admin'], 'a@b.com', true, step) })
beforeEach(() => localStorage.clear())

it('offers two-step login as a choice, and "Gösterme" hides it for good', async () => {
  const user = userEvent.setup()
  open('off')
  expect(screen.getByRole('note')).toHaveTextContent('Zorunlu değildir')
  await user.click(screen.getByRole('button', { name: 'Gösterme' }))
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
  open('off') // the site is opened again
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
})

it('is not there when two-step login is on', () => {
  open('done')
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
})
