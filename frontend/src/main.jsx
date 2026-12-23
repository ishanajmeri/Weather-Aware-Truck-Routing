import React from 'react'
import { createRoot } from 'react-dom/client'
import { CssBaseline, ThemeProvider, createTheme } from '@mui/material'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/manrope'
import 'leaflet/dist/leaflet.css'
import './styles.css'
import App from './App'

const theme = createTheme({
  palette: {
    primary: { main: '#1d5b47', dark: '#174735' },
    background: { default: '#f6f7f3', paper: '#ffffff' },
    text: { primary: '#192b25', secondary: '#52635a' },
    divider: '#e2e8df',
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: '"DM Sans Variable", sans-serif',
    h1: { fontFamily: '"Manrope Variable", sans-serif', fontWeight: 800 },
    h2: { fontFamily: '"Manrope Variable", sans-serif', fontWeight: 800 },
    h3: { fontFamily: '"Manrope Variable", sans-serif', fontWeight: 800 },
    button: { fontWeight: 700, textTransform: 'none' },
  },
  components: {
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: { backgroundColor: '#fbfcfa' },
        notchedOutline: { borderColor: '#dce5da' },
        input: { fontSize: '0.94rem', minWidth: 0 },
      },
    },
    MuiTooltip: { defaultProps: { enterDelay: 350 } },
  },
})

createRoot(document.querySelector('#root')).render(
  <React.StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <App />
    </ThemeProvider>
  </React.StrictMode>,
)
