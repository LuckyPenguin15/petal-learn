import { useRoute } from './lib/router'
import { useTheme } from './lib/theme'
import Library from './pages/Library'
import SetEditor from './pages/SetEditor'
import Learn from './pages/Learn'

export default function App() {
  const route = useRoute()
  const theme = useTheme()
  if (route.name === 'learn') return <Learn key={route.id} setId={route.id} theme={theme} />
  if (route.name === 'edit') return <SetEditor key={route.id} setId={route.id} theme={theme} />
  if (route.name === 'new') return <SetEditor key="new" theme={theme} />
  return <Library theme={theme} />
}
