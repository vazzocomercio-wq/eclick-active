/**
 * Primeiro nome do cliente a partir do que o WhatsApp mostra no perfil.
 * O perfil é texto livre: vem com emoji, nome de loja, frase ou telefone.
 * Na dúvida devolve null, e a mensagem sai sem nome: errar o nome é pior.
 */
const TITULOS = new Set(['sr', 'sra', 'srta', 'dr', 'dra', 'prof', 'profa', 'eng', 'pr', 'pra', 'dona', 'seu', 'tio', 'tia']);

/** Se qualquer palavra for destas, o perfil é de empresa, apelido ou frase. */
const NAO_E_PESSOA = new Set(
  `loja lojas store shop ltda eireli mei epp cnpj comercio comercial distribuidora distribuidor atacado varejo grupo empresa oficial
  vendas venda atendimento suporte contato financeiro sac delivery marketing agencia studio estudio atelier ateliê grafica impressao
  impressoes print prints printer printing maker farm filamentos tech tecnologia solucoes servicos assistencia clinica consultorio
  restaurante pizzaria lanchonete padaria mercado moveis modas moda presentes papelaria decor decoracoes design artes arte brindes
  personalizados imoveis imobiliaria construtora engenharia auto pecas oficina salao barbearia barber academia escola igreja
  cliente usuario user whatsapp business teste test probe admin deus amor mae pai vida gratidao fe foco paz
  o a os as eu meu minha nao so sou tudo sem com em no na e um uma que se ate por para`.split(/\s+/),
);

const semAcento = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function primeiroNome(perfil: string | null | undefined): string | null {
  // NFKC traz letras enfeitadas (𝓙𝓸ã𝓸) de volta ao alfabeto comum.
  const texto = (perfil ?? '').normalize('NFKC').slice(0, 80);
  // Site, e-mail, @perfil e "Nome 3D" não são nome de pessoa.
  if (/[@/]|\d|\.(com|br|net)\b/i.test(texto)) return null;
  const palavras = texto.match(/[\p{L}\p{M}'’]+/gu) ?? [];
  while (palavras.length > 1 && TITULOS.has(semAcento(palavras[0]!))) palavras.shift();
  const nome = palavras[0]?.replace(/^['’]+|['’]+$/g, '') ?? '';
  // A segunda palavra pode ser "da", "e", "dos": só a primeira passa pelas palavras curtas.
  if (palavras.some((p, i) => NAO_E_PESSOA.has(semAcento(p)) && (i === 0 || p.length > 3))) return null;
  if (!/^[\p{Script=Latin}\p{M}'’]{2,15}$/u.test(nome) || !/[aeiouy]/.test(semAcento(nome))) return null;
  // Só ajeita quem veio todo em maiúscula ou minúscula: "DiLeide" fica como está.
  const uniforme = nome === nome.toUpperCase() || nome === nome.toLowerCase();
  return uniforme ? nome[0]!.toUpperCase() + nome.slice(1).toLowerCase() : nome;
}

/** Nome do cadastro (a equipe pode ter corrigido) e, sem ele, o do perfil do WhatsApp. */
export function nomeDoContato(c: { name?: string | null; whatsapp_profile_name?: string | null } | null | undefined): string | null {
  const vale = (n?: string | null) => (n && /\p{L}{2}/u.test(n) ? n.trim() : null);
  return vale(c?.name) ?? vale(c?.whatsapp_profile_name);
}
