import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'
// themes.css MUST load last: every rule here is a theme override / motion
// token / studio style that has to win the cascade at equal specificity against
// the base styles.css.
import './styles/themes.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>
)
