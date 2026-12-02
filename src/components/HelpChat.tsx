
import { useState } from 'react'
import { MessageCircle, X, ArrowLeft, ArrowUpRight } from 'lucide-react'

type HelpTopic = {
  title: string
  answer: string
  page: string
}

const topics: HelpTopic[] = [
  {
    title: 'Dashboard',
    answer:
      'Your dashboard gives you an overview of your academic activities, including your classes and important university updates.',
    page: 'dashboard',
  },
  {
    title: 'Enrollment',
    answer:
      'The Enrollment Guide provides information about university enrollment procedures. Please follow official RTU announcements for requirements and schedules.',
    page: 'enrollment',
  },
  {
    title: 'Announcements',
    answer:
      'Visit Announcements to view important academic updates and department notices published for students.',
    page: 'announcements',
  },
  {
    title: 'My Profile',
    answer:
      'Your profile contains your account identity and verified academic information. Some details will become available after registration verification.',
    page: 'profile',
  },
  {
    title: 'My Schedule',
    answer:
      'Your class schedule will display the subjects, class times, and classrooms from your approved registration information.',
    page: 'schedule',
  },
]

export function HelpChat() {
  const [isOpen, setIsOpen] = useState(false)
  const [selectedTopic, setSelectedTopic] = useState<HelpTopic | null>(null)

  const isPreview = window.location.pathname.startsWith('/preview')
  const pagePrefix = isPreview ? '/preview' : ''

  function openChat() {
    setIsOpen(true)
  }

  function closeChat() {
    setIsOpen(false)
  }

  function goBack() {
    setSelectedTopic(null)
  }

  return (
    <div className="help-chat">
      {isOpen && (
        <section
          className="help-chat-window"
          role="dialog"
          aria-label="ICSphere Help"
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
                  {selectedTopic.answer}

                  <a
                    className="help-chat-page-link"
                    href={`${pagePrefix}/${selectedTopic.page}`}
                  >
                    Open {selectedTopic.title}
                    <ArrowUpRight size={15} />
                  </a>
                </div>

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
                {topics.map(topic => (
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
