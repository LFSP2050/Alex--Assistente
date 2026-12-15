import Link from "next/link";

const p = { maxWidth: 860, margin: "0 auto", padding: "40px 22px 72px", color: "#edf3f7", lineHeight: 1.7 } as const;
const muted = { color: "#aab6c1" } as const;
const h = { color: "#70c1b1", fontFamily: "Manrope, sans-serif", marginTop: 30 } as const;

export const metadata = {
  title: "Política de Privacidade — ALEX",
  description: "Informação sobre os dados tratados pelo assistente pessoal ALEX.",
};

export default function PrivacyPolicy() {
  return <main style={p}>
    <p style={muted}><Link href="/" style={{ color: "#70c1b1" }}>← ALEX</Link></p>
    <p style={{ ...muted, fontFamily: "DM Mono, monospace", letterSpacing: 1 }}>DOCUMENTO PARA REVISÃO</p>
    <h1 style={{ fontFamily: "Manrope, sans-serif", fontSize: 36, lineHeight: 1.15 }}>Política de Privacidade</h1>
    <p style={muted}>Última atualização: 15 de dezembro de 2026</p>
    <p>Esta política descreve como o ALEX, um projeto pessoal de assistente digital, poderá tratar dados quando utilizas as funcionalidades disponíveis. O ALEX está em desenvolvimento; algumas integrações descritas abaixo só serão ativadas depois de configuradas e autorizadas por ti.</p>

    <h2 style={h}>1. Responsável pelo tratamento</h2>
    <p>Responsável pelo tratamento: <strong>identificação legal a confirmar antes da publicação definitiva</strong>.<br/>Contacto para questões de privacidade: <strong>contacto dedicado a definir</strong>.<br/>Morada postal ou profissional: <strong>a confirmar antes da publicação definitiva</strong>.</p>
    <p>Os campos de identificação e contacto permanecem por preencher. Esta versão é um rascunho de trabalho e não deve ser apresentada como política definitiva nem utilizada como contacto oficial para exercício de direitos.</p>

    <h2 style={h}>2. Dados que podem ser tratados</h2>
    <ul>
      <li><strong>Dados de conta e configuração:</strong> informação necessária para autenticar-te e manter as integrações que escolhas.</li>
      <li><strong>Google Calendar:</strong> eventos, títulos, datas, horários e informação necessária para consultar e gerir o calendário, quando ligas voluntariamente a tua conta Google.</li>
      <li><strong>Todoist:</strong> tarefas, descrições, prioridades e prazos, quando ligas voluntariamente a tua conta Todoist.</li>
      <li><strong>Mensagens:</strong> texto que envias ao assistente para que este possa responder e executar as funcionalidades solicitadas.</li>
      <li><strong>Notificações:</strong> dados técnicos da subscrição push do dispositivo, caso atives notificações.</li>
      <li><strong>Dados bancários:</strong> a ligação ao banco através de um prestador de Open Banking (Enable Banking) está em desenvolvimento. Só deverá ser ativada após autorização explícita no teu banco. O objetivo é obter dados de contas, saldos e movimentos em modo de leitura. Não introduzas credenciais bancárias no ALEX.</li>
    </ul>

    <h2 style={h}>3. Finalidades e fundamento</h2>
    <p>Os dados são tratados para disponibilizar o assistente, gerir agenda e tarefas, apresentar informação que solicites, manter integrações autorizadas, enviar notificações pedidas e proteger o serviço. O tratamento de dados provenientes de contas externas depende da ligação e das permissões que concederes ao respetivo prestador. Quando aplicável, o fundamento será a execução das funcionalidades que pediste e o teu consentimento para a ligação externa.</p>

    <h2 style={h}>4. Prestadores e serviços externos</h2>
    <p>Consoante as funcionalidades utilizadas, os dados podem ser transmitidos aos serviços que escolheste ligar ou que são necessários para operar o ALEX, incluindo Google (Calendar), Todoist, Vercel (alojamento e armazenamento), e o fornecedor de modelo de IA configurado para responder às mensagens. A futura integração bancária poderá envolver a Enable Banking e o ABANCA. Cada prestador trata dados segundo os seus próprios termos e políticas. Esta lista deve ser revista sempre que a arquitetura do ALEX mudar.</p>

    <h2 style={h}>5. Armazenamento e segurança</h2>
    <p>O projeto utiliza mecanismos de autenticação OAuth e cookies protegidos. A implementação atual prevê guardar tokens de integração cifrados no servidor e manter segredos em variáveis de ambiente privadas. A integração Enable Banking em desenvolvimento prevê guardar a sessão inicial cifrada num armazenamento privado. Nenhuma chave privada ou credencial bancária deve ser colocada no código público, no browser ou em mensagens.</p>
    <p>São aplicadas medidas técnicas razoáveis, mas nenhum sistema ligado à Internet pode garantir segurança absoluta. O acesso deve ser limitado ao estritamente necessário.</p>

    <h2 style={h}>6. Conservação</h2>
    <p>Os dados só deverão ser conservados durante o período necessário às funcionalidades pedidas e às finalidades indicadas. A duração concreta depende dos serviços externos ligados e da configuração de armazenamento. Podes desligar integrações; os dados que permaneçam nos serviços externos poderão ter de ser eliminados diretamente nesses serviços.</p>

    <h2 style={h}>7. Os teus direitos</h2>
    <p>Nos termos da legislação de proteção de dados aplicável, incluindo o RGPD, podes solicitar acesso, retificação, apagamento, limitação ou oposição ao tratamento, e exercer o direito à portabilidade quando aplicável. Podes também retirar um consentimento, sem afetar a licitude do tratamento anterior. Para exercer direitos, deverá ser disponibilizado um contacto válido do responsável pelo tratamento antes da publicação definitiva. Podes ainda apresentar reclamação à Comissão Nacional de Proteção de Dados (CNPD).</p>

    <h2 style={h}>8. Transferências internacionais</h2>
    <p>Alguns prestadores podem tratar dados fora do Espaço Económico Europeu. Quando isso aconteça, deverão ser utilizadas as garantias previstas na legislação aplicável pelo prestador responsável. Consulta também a documentação de privacidade de cada serviço externo.</p>

    <h2 style={h}>9. Alterações e contacto</h2>
    <p>Esta política poderá ser atualizada quando forem adicionadas funcionalidades ou prestadores. A versão publicada indicará a data da última atualização. Para qualquer questão, deverá ser disponibilizado um contacto válido antes da publicação definitiva.</p>
    <hr style={{ borderColor: "#25313d", margin: "36px 0" }}/>
    <p style={muted}>Este texto é um rascunho informativo e não substitui a revisão jurídica nem a confirmação da identidade e morada do responsável pelo tratamento. Não deve ser apresentado como política definitiva antes dessa validação.</p>
    <p><Link href="/termos" style={{ color: "#70c1b1" }}>Consultar Termos de Utilização →</Link></p>
  </main>;
}
