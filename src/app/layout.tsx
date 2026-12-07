import './globals.css';
import type {Metadata} from 'next';
export const metadata:Metadata={title:'Pronósticos activos | Análisis de fútbol',description:'Consulta los pronósticos de fútbol de la jornada, sus mercados, cuotas y probabilidades estimadas.'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="es-ES"><body>{children}</body></html>}
