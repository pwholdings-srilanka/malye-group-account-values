import { AccountsPayablePage } from '../features/accounts-payable/pages/AccountsPayablePage'
import { AppProviders } from './AppProviders'

/**
 * Root application component.
 */
export function App() {
  return (
    <AppProviders>
      <AccountsPayablePage />
    </AppProviders>
  )
}

export default App
