import type {
  ProjectRepository,
  ParticipantRepository,
  InterviewRepository,
  ConversationTurnRepository,
  ClaimRepository,
  DiscoveryRepository,
  GapRepository,
  ArtifactRepository,
  JobRepository,
  UsageRepository,
  ExecutionEventRepository,
} from "@handovr/discovery";

export interface PersistencePorts {
  projects: ProjectRepository;
  participants: ParticipantRepository;
  interviews: InterviewRepository;
  turns: ConversationTurnRepository;
  claims: ClaimRepository;
  discovery: DiscoveryRepository;
  gaps: GapRepository;
  artifacts: ArtifactRepository;
  jobs: JobRepository;
  usage: UsageRepository;
  executionEvents: ExecutionEventRepository;
}
