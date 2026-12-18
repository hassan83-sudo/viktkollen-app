import { writeFileSync } from 'node:fs'
import { buildConfirmationEmailSubjectTemplate } from '../src/services/auth/confirmationEmail.js'

const subject = buildConfirmationEmailSubjectTemplate()
const toml = `# Only the confirmation mail is declared so config push leaves other Production auth settings unchanged.
project_id = "bxmdlckrlwzdtcxnsqqr"

[auth.email.template.confirmation]
content_path = "./supabase/templates/confirmation.html"
subject = """${subject.replaceAll('\\', '\\\\').replaceAll('"""', '\\"""')}"""
`

writeFileSync('supabase/config.toml', toml)
