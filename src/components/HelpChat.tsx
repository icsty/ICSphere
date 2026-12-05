
import { useEffect, useRef, useState } from 'react'
import { MessageCircle, X, ArrowLeft, ArrowUpRight } from 'lucide-react'
import { helpTopics } from '../lib/helpTopics'
import { portalApi } from '../lib/portalApi'

type HelpTopic = typeof helpTopics[number]

export function HelpChat({ token }: { token?: string }) {
  const [isOpen, setIsOpen] = useState(false)
  const [selectedTopic, setSelectedTopic] = useState<HelpTopic | null>(null)
  const [answers, setAnswers] = useState<Partial<Record<HelpTopic['page'], { answer?: string; source?: string }>>>({})
  const explanation = selectedTopic ? answers[selectedTopic.page] : undefined
  const opener = useRef<HTMLButtonElement>(null)
  const closer = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (isOpen) closer.current?.focus() }, [isOpen])

  const isPreview = window.location.pathname.startsWith('/preview')
  const pagePrefix = isPreview ? '/preview' : ''

  function openChat() {
    setIsOpen(true)
  }

  function closeChat() {
    setIsOpen(false)
    opener.current?.focus()
  }

  function goBack() {
    setSelectedTopic(null)
  }

  async function explain(topic: HelpTopic) {
    if (!token) return
    setAnswers(current => ({ ...current, [topic.page]: {} }))
    try {
      const result = await portalApi<{ answer: string; source: string }>('assistant', token, { topic: topic.page })
      setAnswers(current => ({ ...current, [topic.page]: result }))
    } catch { setAnswers(current => ({ ...current, [topic.page]: { answer: topic.answer, source: 'guide' } })) }
  }

  return (
    <div className="help-chat">
      {isOpen && (
        <section
          className="help-chat-window"
          role="dialog"
          aria-label="ICSphere Help"
          onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); closeChat() } }}
        >
          <header className="help-chat-header">
            <div className="help-chat-brand">
              <span className="help-chat-brand-icon">
                <MessageCircle size={20} />
              </span>

              <div>
                <h2>ICSphere Help</h2>
                <p>FAQ Assistant</p>
              </div>
            </div>

            <button
              ref={closer}
              type="button"
              className="help-chat-close"
              onClick={closeChat}
              aria-label="Close help chat"
            >
              <X size={20} />
            </button>
          </header>

          <div className="help-chat-content">
            <div className="help-chat-message">
              Hi! 👋 How may I help you?
              <br />
              <br />
              Choose a topic below to learn more about ICSphere.
            </div>

            {selectedTopic ? (
              <>
                <div className="help-chat-user-message">
                  {selectedTopic.title}
                </div>

                <div className="help-chat-message">
                  <div aria-live="polite">{explanation?.answer ?? selectedTopic.answer}</div>
                  {explanation?.source === 'ai' &&
                    <small>AI explanation. Use the linked portal page for official information.</small>}

                  <a
                    className="help-chat-page-link"
                    href={`${pagePrefix}/${selectedTopic.page}`}
                  >
                    Open {selectedTopic.title}
                    <ArrowUpRight size={15} />
                  </a>
                </div>
                {token && !explanation && <button className="text-button" type="button"
                  onClick={() => void explain(selectedTopic)}>Explain this topic</button>}
                {explanation && !explanation.answer && <p role="status">Preparing an explanation…</p>}

                <button
                  type="button"
                  className="help-chat-back"
                  onClick={goBack}
                >
                  <ArrowLeft size={15} />
                  Back to topics
                </button>
              </>
            ) : (
              <div className="help-chat-topics">
                {helpTopics.map(topic => (
                  <button
                    type="button"
                    key={topic.title}
                    onClick={() => setSelectedTopic(topic)}
                  >
                    {topic.title}
                    <ArrowUpRight size={15} />
                  </button>
                ))}
              </div>
            )}
          </div>

          <footer className="help-chat-footer">
            Automated answers · FAQ Assistant
          </footer>
        </section>
      )}

      <button
        ref={opener}
        type="button"
        className="help-chat-toggle"
        onClick={isOpen ? closeChat : openChat}
        aria-label={isOpen ? 'Close help chat' : 'Open help chat'}
        aria-expanded={isOpen}
      >
        {isOpen ? <X size={24} /> : <MessageCircle size={24} />}
      </button>
    </div>
  )
}
