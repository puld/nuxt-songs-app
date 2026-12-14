import { createApp } from 'vue'
// Те же цвета и шрифт, что у песенника: от шрифта зависят переносы строк, а
// значит и то, над каким словом окажется аккорд
import '../../../assets/css/main.css'
import App from './App.vue'
import { initTheme } from './theme.js'

// До монтирования — иначе страница на миг мигнула бы светлой
initTheme()
createApp(App).mount('#app')
