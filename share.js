#!/usr/bin/env node
import express from 'express'
import archiver from 'archiver'
import { promises as fs } from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

function escapeHtml (value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function formatEntryHref (basePath, entryName) {
  const normalizedBasePath = basePath === '/' ? '' : basePath
  return `/files${normalizedBasePath}/${encodeURIComponent(entryName)}`
}

async function getDirectoryListing (directoryPath) {
  const dirEntries = await fs.readdir(directoryPath, { withFileTypes: true })

  return dirEntries
    .map((entry) => ({
      name: entry.name,
      isDirectory: entry.isDirectory()
    }))
    .sort((left, right) => {
      if (left.isDirectory !== right.isDirectory) {
        return left.isDirectory ? -1 : 1
      }

      return left.name.localeCompare(right.name)
    })
}

function renderDirectoryPage (currentPath, entries) {
  const parentPath = currentPath === '/' ? null : path.posix.dirname(currentPath)
  const parentHref = parentPath === '/' ? '/' : parentPath
  const title = currentPath === '/' ? 'Index of /' : `Index of ${currentPath}`
  const items = entries
    .map((entry) => {
      const suffix = entry.isDirectory ? '/' : ''
      const href = entry.isDirectory
        ? `${formatEntryHref(currentPath, entry.name)}/`
        : formatEntryHref(currentPath, entry.name)

      return `<li><a href="${href}">${escapeHtml(entry.name)}${suffix}</a></li>`
    })
    .join('')

  const parentLink = parentPath === null
    ? ''
    : `<li><a href="${parentHref}">../</a></li>`

  return `
    <html>
      <head>
        <title>${escapeHtml(title)}</title>
        <style>
          body {
            font-family: sans-serif;
            margin: 2rem;
          }

          h1 {
            margin-bottom: 0.5rem;
          }

          ul {
            padding-left: 1.25rem;
          }

          li {
            margin: 0.35rem 0;
          }
        </style>
      </head>
      <body>
        <h1>${escapeHtml(title)}</h1>
        <p><a href="/download">Download current directory as ZIP</a></p>
        <ul>
          ${parentLink}
          ${items}
        </ul>
      </body>
    </html>
  `
}

export function startServer (directory, port = 3000) {
  const app = express()
  const rootDirectory = path.resolve(directory)

  async function sendDirectoryListing (relativePath, res) {
    const normalizedPath = relativePath ? path.posix.normalize(`/${relativePath}`) : '/'
    const relativeFsPath = normalizedPath === '/' ? '.' : normalizedPath.slice(1)
    const directoryPath = path.resolve(rootDirectory, relativeFsPath)

    if (!directoryPath.startsWith(rootDirectory)) {
      res.status(403).send('Forbidden')
      return
    }

    try {
      const entries = await getDirectoryListing(directoryPath)
      res.send(renderDirectoryPage(normalizedPath, entries))
    } catch (error) {
      if (error.code === 'ENOENT') {
        res.status(404).send('Directory not found')
        return
      }

      res.status(500).send('Unable to read directory')
    }
  }

  app.get('/download', (req, res) => {
    const zipName = `${path.basename(rootDirectory)}.zip`

    res.setHeader('Content-Type', 'application/zip')
    res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`)

    const archive = archiver('zip', { zlib: { level: 9 } })

    archive.on('error', (err) => {
      res.status(500).send('Error creating zip file')
    })

    archive.pipe(res)
    archive.directory(rootDirectory, false)
    archive.finalize()
  })

  app.use('/files', express.static(rootDirectory, { index: false }))

  app.get('/', async (req, res) => {
    await sendDirectoryListing('', res)
  })

  app.get('/files/*path', async (req, res, next) => {
    const requestedPath = req.params.path
    const filePath = path.resolve(rootDirectory, requestedPath)

    if (!filePath.startsWith(rootDirectory)) {
      res.status(403).send('Forbidden')
      return
    }

    try {
      const stats = await fs.stat(filePath)

      if (!stats.isDirectory()) {
        next()
        return
      }

      await sendDirectoryListing(requestedPath, res)
    } catch (error) {
      if (error.code === 'ENOENT') {
        res.status(404).send('Not found')
        return
      }

      next(error)
    }
  })

  app.listen(port, () => {
    console.log(`Server running on http://localhost:${port}`)
  }, (err) => {
    if (err) {
      console.error('Failed to start server:', err)
    }
  })

  app.on('error', (err) => {
    console.error('Server error:', err)
  })
}

// Start if run directly
// Tell user which directory is being shared and on which port
const directory = process.argv[2] || '.'
const port = 4000
console.log(`Sharing directory "${directory}" on http://localhost:${port}`)
startServer(directory, port)
