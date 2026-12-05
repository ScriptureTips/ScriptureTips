import { type DynamicModule, Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import { bookFormat } from "@scripturetips/book/format";
import { AnnotationsController } from "./annotations/annotations.controller.ts";
import { AnnotationsService } from "./annotations/annotations.service.ts";
import { CollectionsController } from "./annotations/collections.controller.ts";
import { CollectionsService } from "./annotations/collections.service.ts";
import { AuthModule } from "./auth/auth.module.ts";
import type { AccountSettings } from "./auth/config.ts";
import { AuthorshipService } from "./compilations/authorship.service.ts";
import { CompilationsController } from "./compilations/compilations.controller.ts";
import { CompilationsService } from "./compilations/compilations.service.ts";
import { DATABASE, type Database, DatabaseModule } from "./database.ts";
import {
  DocumentCollectionsController,
  DocumentsController,
} from "./documents/documents.controller.ts";
import { DocumentsService } from "./documents/documents.service.ts";
import {
  DOCUMENT_SETTINGS,
  type DocumentSettings,
  documentSettingsFromEnv,
} from "./documents/settings.ts";
import { LinksController } from "./links/links.controller.ts";
import { LinksService } from "./links/links.service.ts";
import { CheckpointsService } from "./pdf-builds/checkpoints.service.ts";
import { CompilationSizesService } from "./pdf-builds/compilation-sizes.service.ts";
import { EditionContentService } from "./pdf-builds/edition-content.service.ts";
import { EditionTranslatorNotesService } from "./pdf-builds/edition-translator-notes.service.ts";
import { EditionsController } from "./pdf-builds/editions.controller.ts";
import { EditionsService } from "./pdf-builds/editions.service.ts";
import { LayoutOptionsController } from "./pdf-builds/layout-options.controller.ts";
import { ReleaseContentService } from "./pdf-builds/release-content.service.ts";
import { ReleasesController } from "./pdf-builds/releases.controller.ts";
import { ReleasesService } from "./pdf-builds/releases.service.ts";
import { type BuildSettings, buildSettingsFromEnv } from "./pdf-builds/settings.ts";
import { BUILD_SETTINGS } from "./pdf-builds/tokens.ts";
import { PublicationsController } from "./publications/publications.controller.ts";
import { PublicationsService } from "./publications/publications.service.ts";
import { SavedPagesController } from "./saved-pages/saved-pages.controller.ts";
import { SavedPagesService } from "./saved-pages/saved-pages.service.ts";
import { SearchController } from "./search/search.controller.ts";
import { SearchService } from "./search/search.service.ts";
import { StudyController } from "./study/study.controller.ts";
import { StudyService } from "./study/study.service.ts";
import { TranslationsController } from "./translations/translations.controller.ts";
import { TranslationsService } from "./translations/translations.service.ts";
import { WidgetController } from "./widget/widget.controller.ts";
import { WidgetService } from "./widget/widget.service.ts";
import { pgJobQueue, RemoteJobs } from "./workers/jobs.ts";
import type { TokenSettings } from "./workers/registry.ts";
import { uploadChunkBytesFromEnv } from "./workers/settings.ts";
import { REMOTE_JOBS, WORKER_TOKENS } from "./workers/tokens-di.ts";
import { WorkerController } from "./workers/worker.controller.ts";

@Module({
  controllers: [
    TranslationsController,
    CompilationsController,
    PublicationsController,
    EditionsController,
    LayoutOptionsController,
    ReleasesController,
    StudyController,
    SearchController,
    LinksController,
    AnnotationsController,
    CollectionsController,
    DocumentCollectionsController,
    DocumentsController,
    SavedPagesController,
    WidgetController,
    WorkerController,
  ],
  providers: [
    TranslationsService,
    CompilationsService,
    AuthorshipService,
    PublicationsService,
    EditionsService,
    CompilationSizesService,
    CheckpointsService,
    EditionTranslatorNotesService,
    EditionContentService,
    ReleasesService,
    ReleaseContentService,
    StudyService,
    SearchService,
    LinksService,
    AnnotationsService,
    CollectionsService,
    DocumentsService,
    SavedPagesService,
    WidgetService,
  ],
})
export class AppModule implements OnApplicationShutdown {
  constructor(@Inject(BUILD_SETTINGS) private readonly builds: BuildSettings) {}

  /**
   * The app on a database (`DATABASE_URL`, or the URL given), with its account and PDF build
   * settings (from the environment when not given: their full-build queue is in the database),
   * the settings for remote workers' tokens (null: their routes are disabled), and the chunk size
   * their uploads are in, and the limits on users' documents (both from the environment when not
   * given).
   */
  static create(
    accounts: AccountSettings,
    builds: BuildSettings | undefined,
    workers: TokenSettings | null,
    databaseUrl?: string,
    uploadChunkBytes: number = uploadChunkBytesFromEnv(),
    documents: DocumentSettings = documentSettingsFromEnv(),
  ): DynamicModule {
    return {
      module: AppModule,
      imports: [DatabaseModule.forUrl(databaseUrl), AuthModule.forSettings(accounts)],
      providers: [
        builds
          ? { provide: BUILD_SETTINGS, useValue: builds }
          : {
              provide: BUILD_SETTINGS,
              useFactory: (db: Database) => buildSettingsFromEnv(pgJobQueue(db)),
              inject: [DATABASE],
            },
        { provide: WORKER_TOKENS, useValue: workers },
        { provide: DOCUMENT_SETTINGS, useValue: documents },
        {
          provide: REMOTE_JOBS,
          useFactory: (db: Database, settings: BuildSettings) =>
            new RemoteJobs(db, settings.store, bookFormat(), uploadChunkBytes),
          inject: [DATABASE, BUILD_SETTINGS],
        },
      ],
    };
  }

  async onApplicationShutdown(): Promise<void> {
    const { full, preview, boost, document } = this.builds.queues;
    await Promise.all([full.close(), preview.close(), boost.close(), document.close()]);
  }
}
