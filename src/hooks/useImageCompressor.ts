import { compressBrowserImage, isBrowserImage } from '@/lib/browserImage'
import { useState, useCallback } from 'react'

export interface CompressFileItem {
  id: string
  file: File
  status: 'pending' | 'processing' | 'done' | 'failed'
  error?: string
  output?: Blob
}

export function useImageCompressor() {
  const [files, setFiles] = useState<CompressFileItem[]>([])
  const [isProcessing, setIsProcessing] = useState(false)
  const [progress, setProgress] = useState(0)

  const addFiles = useCallback((fileList: FileList | null) => {
    if (!fileList) return
    const newFiles = Array.from(fileList)
      .filter(isBrowserImage)
      .slice(0, 50)
      .map((f) => ({
        id: crypto.randomUUID(),
        file: f,
        status: 'pending' as const,
      }))

    setFiles((prev) => [...prev, ...newFiles].slice(0, 50))
  }, [])

  const removeFile = useCallback((id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id))
  }, [])

  const clearFiles = useCallback(() => {
    setFiles([])
    setProgress(0)
  }, [])

  const processFiles = useCallback(async () => {
    if (files.length === 0) return
    setIsProcessing(true)
    setProgress(0)

    let processed = 0
    try {
      for (const file of files.filter((item) => item.status !== 'done')) {
        setFiles((current) => current.map((item) => item.id === file.id ? { ...item, status: 'processing', error: undefined } : item))
        try {
          const output = await compressBrowserImage(file.file)
          setFiles((current) => current.map((item) => item.id === file.id ? { ...item, status: 'done', output } : item))
        } catch (error) {
          setFiles((current) => current.map((item) => item.id === file.id ? { ...item, status: 'failed', error: String(error) } : item))
        }
        setProgress(++processed)
      }
    } finally {
      setIsProcessing(false)
    }
  }, [files])

  return {
    files,
    isProcessing,
    progress,
    addFiles,
    removeFile,
    clearFiles,
    processFiles,
  }
}
