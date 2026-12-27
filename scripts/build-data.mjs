/**
 * Locks Excel data with the team password and writes public/built-in-data.json, which is published with the site.
 *
 *   npm run data -- "MCCI_Bearing_Database.xlsx"          an export from the app
 *   npm run data -- stock.xlsm motors.xlsx overhaul.xlsx  the three company workbooks
 *
 * The password is read from the MCCI_DATA_PASSWORD environment variable, or typed when it is not set.
 * Add --new-password to change it. Every device then asks for the new one.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { createServer } from 'vite'

const output = new URL('../public/built-in-data.json', import.meta.url)
const args = process.argv.slice(2)
const newPassword = args.includes('--new-password')
const paths = args.filter((argument) => !argument.startsWith('--'))

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
try {
  if (!paths.length) throw new Error('Name the Excel file, or the three company workbooks.')
  const { readWorkbook } = await server.ssrLoadModule('/src/lib/workbook.ts')
  const { readCompanySources } = await server.ssrLoadModule('/src/lib/companyImport.ts')
  const { deriveKey, lockData, openData } = await server.ssrLoadModule('/src/lib/builtInData.ts')

  const files = paths.map((path) => new File([readFileSync(path)], basename(path)))
  const imported = files.length === 1
    ? { data: await readWorkbook(files[0]), summary: `Read ${files[0].name}.`, warnings: [] }
    : await readCompanySources(files)
  console.log([imported.summary, ...imported.warnings.map((warning) => `- ${warning}`)].join('\n'))

  let password = process.env.MCCI_DATA_PASSWORD?.trim() ?? ''
  if (!password) {
    const prompt = createInterface({ input: process.stdin, output: process.stdout })
    password = (await prompt.question('Team password: ')).trim()
    prompt.close()
  }
  // The locked file is public, so anyone can try passwords against it. A short one can be guessed.
  if (password.length < 16) throw new Error('Use a password of at least 16 characters, such as four or five random words.')

  const previous = existsSync(output) ? JSON.parse(readFileSync(output, 'utf8')) : null
  if (previous && !newPassword && !await openData(previous, await deriveKey(password, previous.salt, previous.iterations))) {
    throw new Error('This is not the password of the current data. Use --new-password to change it.')
  }
  const name = files.length === 1 ? files[0].name : 'MCCI source workbooks'
  const locked = await lockData({ name, data: imported.data }, password, new Date().toISOString(), newPassword ? undefined : previous?.salt)
  writeFileSync(output, `${JSON.stringify(locked)}\n`)
  console.log('Wrote public/built-in-data.json. Publish the site to give this data to every device.')
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await server.close()
}
