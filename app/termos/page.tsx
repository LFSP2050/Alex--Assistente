import Link from "next/link";

const p = { maxWidth: 860, margin: "0 auto", padding: "40px 22px 72px", color: "#edf3f7", lineHeight: 1.7 } as const;
const muted = { color: "#aab6c1" } as const;
const h = { color: "#70c1b1", fontFamily: "Manrope, sans-serif", marginTop: 30 } as const;

export const metadata = {
  title: "Termos de Utilização — ALEX",
  description: "Condições de utilização do assistente pessoal ALEX.",
};

export default function Terms() {
  return <main style={p}>
    <p style={muted}><Link href="/" style={{ color: "#70c1b1" }}>← ALEX</Link></p>
    <p style={{ ...muted, fontFamily: "DM Mono, monospace", letterSpacing: 1 }}>DOCUMENTO PARA REVISÃO</p>
    <h1 style={{ fontFamily: "Manrope, sans-serif", fontSize: 36, lineHeight: 1.15 }}>Termos de Utilização</h1>
    <p style={muted}>Última atualização: 15 de dezembro de 2026</p>
    <p>Estes termos descrevem as condições propostas para utilizar o ALEX, um projeto pessoal de assistente digital ainda em desenvolvimento. Ao utilizar o serviço, deves fazê-lo de forma lícita e respeitar estes termos, depois de serem publicados na sua versão definitiva.</p>

    <h2 style={h}>1. Identificação e contacto</h2>
    <p>Responsável pelo ALEX: <strong>Luís Filipe Simões Pratas</strong>.<br/>Contacto: <a href="mailto:pratas.luis2001@gmail.com" style={{ color: "#70c1b1" }}>pratas.luis2001@gmail.com</a>.<br/>Morada: <strong>Largo São Julião, 2000-068 Santarém, Portugal (sem número de porta)</strong>.</p>

    <h2 style={h}>2. O que é o ALEX</h2>
    <p>O ALEX é um assistente digital experimental que reúne funcionalidades de conversação, agenda, tarefas, notificações e integrações com serviços externos. As funcionalidades podem mudar, ficar temporariamente indisponíveis ou ser descontinuadas durante o desenvolvimento.</p>

    <h2 style={h}>3. Utilização responsável</h2>
    <p>Comprometes-te a utilizar o ALEX apenas para fins legais, a não tentar aceder a contas ou dados de terceiros sem autorização, a não interferir com a segurança ou disponibilidade do serviço e a fornecer apenas informação que tenhas legitimidade para utilizar.</p>

    <h2 style={h}>4. Integrações e autorizações</h2>
    <p>Algumas funcionalidades dependem de serviços externos, como Google Calendar e Todoist. A ligação é opcional e exige autorização na plataforma respetiva. És responsável por rever as permissões solicitadas e podes revogar o acesso nas definições do serviço externo.</p>
    <p>A integração bancária através de Open Banking está em desenvolvimento. Se vier a ser disponibilizada, dependerá de autorização expressa no banco e das condições do prestador autorizado. A funcionalidade prevista é de consulta em modo de leitura; o ALEX não deverá iniciar pagamentos ou transferências. Nunca forneças ao ALEX palavras-passe, códigos de acesso ou credenciais bancárias.</p>

    <h2 style={h}>5. Informação financeira e decisões</h2>
    <p>O ALEX pode organizar dados, apresentar cálculos, resumos e estimativas com base na informação disponível. Não é um banco, instituição de pagamento, intermediário financeiro, contabilista ou consultor financeiro. Os resultados podem conter erros, atrasos ou dados incompletos. Confirma sempre saldos, movimentos, prazos e decisões importantes junto da instituição ou profissional competente. Não tomes decisões exclusivamente com base numa resposta automática.</p>

    <h2 style={h}>6. Inteligência artificial</h2>
    <p>As respostas são geradas automaticamente e podem ser incorretas, incompletas ou desatualizadas. Deves verificar informação importante antes de agir. O ALEX não substitui aconselhamento médico, jurídico, fiscal ou financeiro profissional.</p>

    <h2 style={h}>7. Disponibilidade e alterações</h2>
    <p>Por se tratar de um projeto em desenvolvimento, o serviço é disponibilizado numa base experimental, sem garantia de disponibilidade contínua, ausência de erros ou conservação ininterrupta de dados. Podem ser introduzidas alterações para corrigir, melhorar ou proteger o serviço.</p>

    <h2 style={h}>8. Serviços de terceiros</h2>
    <p>Google, Todoist, Vercel, fornecedores de modelos de IA e, futuramente, prestadores de Open Banking são serviços independentes, sujeitos aos seus próprios termos e políticas. O responsável pelo ALEX não controla a disponibilidade nem todas as práticas desses serviços.</p>

    <h2 style={h}>9. Limitação e responsabilidade</h2>
    <p>Na medida permitida pela lei, o ALEX é disponibilizado em caráter experimental e não garante que as respostas ou operações automatizadas estejam sempre corretas. Nada nestes termos exclui ou limita direitos ou responsabilidades que não possam ser excluídos ou limitados ao abrigo da lei aplicável, incluindo direitos imperativos dos consumidores.</p>

    <h2 style={h}>10. Privacidade e dados pessoais</h2>
    <p>O tratamento de dados pessoais é descrito na <Link href="/politica-de-privacidade" style={{ color: "#70c1b1" }}>Política de Privacidade</Link>, que faz parte da informação disponibilizada aos utilizadores.</p>

    <h2 style={h}>11. Lei aplicável e contacto</h2>
    <p>Estes termos devem ser interpretados de acordo com a legislação portuguesa e europeia aplicável, sem prejuízo das normas imperativas de proteção do consumidor. Para questões ou pedidos, contacta <a href="mailto:pratas.luis2001@gmail.com" style={{ color: "#70c1b1" }}>pratas.luis2001@gmail.com</a>.</p>
    <hr style={{ borderColor: "#25313d", margin: "36px 0" }}/>
    <p style={muted}>Este texto é um rascunho para revisão. A identificação legal e a morada foram indicadas pelo responsável do projeto. O texto continua sujeito a revisão jurídica antes da publicação definitiva.</p>
    <p><Link href="/politica-de-privacidade" style={{ color: "#70c1b1" }}>← Política de Privacidade</Link></p>
  </main>;
}
