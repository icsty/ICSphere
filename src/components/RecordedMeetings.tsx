import { meetingFieldLabel, savedMeetingPairs, type MeetingValues } from '../lib/registrationMeetings'

export default function RecordedMeetings({ subject }: { subject: MeetingValues }) {
  const meetings = savedMeetingPairs(subject)
  if (!meetings) return <div className="recorded-meetings">
    <p className="muted">As recorded</p>
    <dl>
      <dt>Schedule</dt><dd>{subject.schedule || '—'}</dd>
      <dt>Classroom</dt><dd>{subject.classroom || '—'}</dd>
    </dl>
  </div>

  return <ul className="recorded-meetings" aria-label="Meetings" role="list">
    {meetings.map((meeting, index) => <li key={index}>
      <dl>
        <dt>Schedule</dt><dd>{meetingFieldLabel('schedule', meeting.schedule)}</dd>
        <dt>Classroom</dt><dd>{meetingFieldLabel('classroom', meeting.classroom)}</dd>
      </dl>
    </li>)}
  </ul>
}
